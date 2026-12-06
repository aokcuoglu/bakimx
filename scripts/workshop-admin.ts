import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"
import { ADDON_FEATURES, computeTrialEnd, normalizeAddons, TRIAL_BUSINESS_DAYS } from "../src/lib/plan"
import { diffAddons, workshopAddonsSchema, type AddonsDiff } from "../src/lib/validations/workshop-addons"
import { planAddonFanOut, resolveAddonTargets, type AddonTargetClient } from "../src/lib/admin/addon-targets"
import { applyAdminAddonsTx } from "../src/lib/admin/apply-addons"
import { pickAccountWorkshopId } from "../src/lib/billing/account-pick"
import { istanbulDayKey } from "../src/lib/istanbul-time"
import { splitBranchCounts } from "../src/lib/branches/reopen-branch"
import { reopenBranchTx, type ReopenBranchTxResult } from "../src/lib/branches/reopen-branch-tx"
import { resolveBranchReopenRecipient, type BranchReopenRecipient } from "../src/lib/branches/reopen-branch-recipient"
import { BRANCH_STATUS_LABELS, closedBranchTag } from "../src/lib/branches/branch-status"
import {
  approveBranchInheritingPlanTx,
  syncBranchPlanIfAccountTx,
} from "../src/lib/billing/branch-plan-sync"
import { clampPaidBranchSlots, currentPaidBranchSlots, MAX_EXTRA_BRANCH_SLOTS } from "../src/lib/billing/branch-slots"
import { parseAddonCancellations } from "../src/lib/billing/addon-cancellation"
import { addonCancellationsColumn } from "../src/lib/billing/addon-cancellations-column"
import { pruneBranchSlotCancellation } from "../src/lib/billing/admin-addon-cancellations"
import { clearAddonCancellationTx, type ClearAddonCancellationResult } from "../src/lib/admin/clear-addon-cancellation"
import {
  PENDING_CANCELLATION_ACCOUNT_QUERY,
  listPendingAddonCancellations,
  type PendingCancellationAccountRows,
  type PendingCancellationFilter,
} from "../src/lib/admin/pending-cancellation-summary"
import { ADDON_ORDER_KEYS, isAddonOrderKey, type AddonOrderKey } from "../src/lib/billing/addon-pricing"
import { ADMIN_ADDON_CANCELLATION_STATE_LABELS } from "../src/lib/billing/admin-addon-cancellations"
import { lockAccountOfWorkshopTx, lockAccountThenBranchesTx } from "../src/lib/billing/account-lock"
import { addPeriod } from "../src/lib/billing/period"
import { buildPoolConfig } from "../src/lib/pg-connection"
import { classifyBranchDrift, formatDriftReport, scanOrgBranchDrift } from "../src/lib/billing/branch-drift"
import { STALE_BRANCH_LINK_QUERY, selectStaleBranchLinks } from "../src/lib/stale-branch-link-drift"
import { TECHNICIAN_LINK_QUERY, selectTechnicianLinkIssues } from "../src/lib/technician-link-drift"
import { MEMBERSHIP_DRIFT_QUERY, ROLE_AUDIT_ACTIONS, selectAuditMismatches, selectMembershipDrift } from "../src/lib/membership-drift"
import { branchHealSucceeded, healLapsedBranchTx } from "../src/lib/billing/branch-plan-heal"

/**
 * Manual workshop administration (early-access, before self-serve billing).
 *
 * Usage (run from project root):
 *   bun run workshop list
 *   bun run workshop approve <workshopId|ownerEmail>
 *   bun run workshop reject  <workshopId|ownerEmail>
 *   bun run workshop set-plan <workshopId|ownerEmail> <starter|pro|premium> [status] [--cycle monthly|yearly] [--ends-in <gün>]
 *   bun run workshop set-seats <workshopId|ownerEmail> <ek_koltuk_sayısı>
 *   bun run workshop branch-slots <workshopId|ownerEmail> <ek_şube_hakkı> [--apply]
 *   bun run workshop sync-branches <workshopId|ownerEmail> [--apply]   yalnız kilitli+onarılabilir şubeleri onarır (#1128)
 *   bun run workshop sync-branches --all                               tüm kuruluşları salt-okunur tarar (--apply yok)
 *   bun run workshop addons [workshopId|ownerEmail]
 *   bun run workshop set-addons <workshopId|ownerEmail> <özellik,özellik|none> [--apply]
 *   bun run workshop clear-cancellation <workshopId|ownerEmail> <vinLookup|ocrIntake|multiBranch> [--apply]
 *   bun run workshop reopen-branch <branchWorkshopId> [--no-restore] [--notify] [--apply]   kapalı şubeyi yeniden açar (kuru çalıştırma varsayılan, #1216; --notify = işlemden sonra sahibe e-posta, #1466)
 *   bun run workshop pending-cancellations [--due]                     bekleyen dönem sonu iptallerini listeler (salt-okunur, #1213)
 *   bun run workshop membership-role-drift [--apply | --audit]           ev atölyesi üyeliği ≠ User.role/isActive olanları raporlar; --apply üyeliği User'a eşitler (#1443)
 *   bun run workshop technician-link-report                              çift bağlı / atölye dışı personel bağlarını raporlar (salt-okunur, argüman almaz, #1500)
 *   bun run workshop team-link-report                                    kapalı şubeden kalan bayat ekip/personel bağlarını raporlar (salt-okunur, argüman almaz, #1512)
 *
 * `approve` flips the workshop to approved AND starts the 7-business-day trial.
 */

// DATABASE_URL önce: `.env.local`'de sslmode'u taşıyan URL odur. DIRECT_URL'i
// tercih etmek AWS RDS'e SSM tüneli üzerinden bağlanırken P1010
// (`DatabaseAccessDenied`) veriyordu — RDS şifresiz TLS'i reddeder ve
// DIRECT_URL'de `sslmode=no-verify` yok. buildPoolConfig ayrıca DB_SSL_NO_VERIFY
// yolunu ve ölü tünelde sonsuza asılmayı önleyen bağlantı zaman aşımını getirir.
const pool = new Pool(buildPoolConfig(process.env.DATABASE_URL || process.env.DIRECT_URL || ""))
const adapter = new PrismaPg(pool)
const prisma = new PrismaClient({ adapter })

const TIERS = ["starter", "pro", "premium"] as const
const STATUSES = ["trialing", "active", "past_due", "canceled"] as const
const CYCLES = ["monthly", "yearly"] as const
type Tier = (typeof TIERS)[number]
type Status = (typeof STATUSES)[number]
type Cycle = (typeof CYCLES)[number]

const DAY_MS = 24 * 60 * 60 * 1000

export type PaidPeriodOptions = { cycle?: Cycle; endsInDays?: number }

/**
 * `set-plan`'in konumsal olmayan bayraklarını ayrıştırır.
 * Hata dizesi döner (null = sorun yok) ki çağıran tek yerde `fail()` etsin.
 */
export function parsePaidPeriodFlags(
  argv: string[]
): { options: PaidPeriodOptions; error: null } | { options: null; error: string } {
  const options: PaidPeriodOptions = {}
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    const value = argv[i + 1]
    if (flag === "--cycle") {
      if (!value || !CYCLES.includes(value as Cycle)) {
        return { options: null, error: `--cycle için geçersiz değer: ${value ?? "(boş)"} (${CYCLES.join(", ")})` }
      }
      options.cycle = value as Cycle
      i++
    } else if (flag === "--ends-in") {
      const n = Number(value)
      if (!value || !Number.isInteger(n)) {
        return { options: null, error: `--ends-in için geçersiz gün sayısı: ${value ?? "(boş)"}` }
      }
      options.endsInDays = n
      i++
    } else {
      return { options: null, error: `Bilinmeyen seçenek: ${flag}` }
    }
  }
  return { options, error: null }
}

/**
 * Ücretli dönemi çözer. `null` = bayrak verilmemiş, dönem alanlarına HİÇ
 * dokunulmaz (eski davranış korunur — bu script'i plan/durum değiştirmek için
 * kullanan mevcut alışkanlıklar bozulmasın).
 *
 * `--ends-in` bilerek negatif/0 günü de kabul eder: `subscription_expired`
 * kilidini ve abonelik bitiş uyarılarını (bkz. `src/lib/billing/lifecycle.ts`)
 * gerçek bir ödeme akışı kurmadan test etmenin tek yolu budur.
 */
export function resolvePaidPeriod(
  now: Date,
  options: PaidPeriodOptions
): { billingCycle: Cycle; currentPeriodEnd: Date } | null {
  const { cycle, endsInDays } = options
  if (cycle === undefined && endsInDays === undefined) return null
  return {
    // Yalnız --ends-in verildiğinde aylık varsayılır: dönem sonu zaten açıkça
    // belirtilmiştir, cycle burada sadece "hangi paketi yeniliyoruz" etiketidir.
    billingCycle: cycle ?? "monthly",
    currentPeriodEnd:
      endsInDays === undefined
        ? addPeriod(now, cycle as Cycle)
        : new Date(now.getTime() + endsInDays * DAY_MS),
  }
}

export type SetAddonsArgs = { addons: ReturnType<typeof normalizeAddons>; apply: boolean }

/**
 * `set-addons` argümanlarını ayrıştırır: `<özellik,özellik|none>` + `--apply`.
 * Liste zod şemasıyla doğrulanır, `normalizeAddons` ile tekilleştirilir.
 * `--apply` yoksa yazım yapılmaz (kuru çalıştırma) — bu script prod'a bağlanabilir.
 */
export function parseSetAddonsArgs(
  list: string | undefined,
  flags: string[]
): { args: SetAddonsArgs; error: null } | { args: null; error: string } {
  if (list === undefined) return { args: null, error: "Kullanım: set-addons <workshopId|ownerEmail> <özellik,özellik|none> [--apply]" }
  let apply = false
  for (const flag of flags) {
    if (flag === "--apply") apply = true
    else return { args: null, error: `Bilinmeyen seçenek: ${flag}` }
  }
  const names = list === "none" ? [] : list.split(",").map((n) => n.trim())
  const parsed = workshopAddonsSchema.safeParse(names)
  if (!parsed.success) {
    return { args: null, error: `Geçersiz ek özellik: ${list} (${ADDON_FEATURES.join(", ")}, none)` }
  }
  return { args: { addons: normalizeAddons(parsed.data), apply }, error: null }
}

export type ClearCancellationArgs = { key: AddonOrderKey; apply: boolean }

const CLEAR_CANCELLATION_USAGE =
  "Kullanım: clear-cancellation <workshopId|ownerEmail> <vinLookup|ocrIntake|multiBranch> [--apply]"

/** `clear-cancellation` argümanları: `<anahtar>` + `--apply` (yoksa kuru çalıştırma). */
export function parseClearCancellationArgs(
  key: string | undefined,
  flags: string[]
): { args: ClearCancellationArgs; error: null } | { args: null; error: string } {
  if (key === undefined) return { args: null, error: CLEAR_CANCELLATION_USAGE }
  if (!isAddonOrderKey(key)) {
    return { args: null, error: `Geçersiz iptal anahtarı: ${key} (${ADDON_ORDER_KEYS.join(", ")})` }
  }
  let apply = false
  for (const flag of flags) {
    if (flag === "--apply") apply = true
    else return { args: null, error: `Bilinmeyen seçenek: ${flag}` }
  }
  return { args: { key, apply }, error: null }
}

export type ReopenBranchArgs = { branchId: string; restoreAccess: boolean; apply: boolean; notify: boolean }

const REOPEN_BRANCH_USAGE = "Kullanım: reopen-branch <branchWorkshopId> [--no-restore] [--notify] [--apply]"

/** `reopen-branch` argümanları: yalnız şube iş yeri kimliği (e-posta değil); `--apply` yoksa kuru çalıştırma. */
export function parseReopenBranchArgs(
  target: string | undefined,
  flags: string[]
): { args: ReopenBranchArgs; error: null } | { args: null; error: string } {
  if (target === undefined) return { args: null, error: REOPEN_BRANCH_USAGE }
  if (target.includes("@")) {
    return { args: null, error: `Şube iş yeri kimliği verin, e-posta değil. ${REOPEN_BRANCH_USAGE}` }
  }
  let apply = false
  let restoreAccess = true
  let notify = false
  for (const flag of flags) {
    if (flag === "--apply") apply = true
    else if (flag === "--notify") notify = true
    else if (flag === "--no-restore") restoreAccess = false
    else return { args: null, error: `Bilinmeyen seçenek: ${flag}` }
  }
  return { args: { branchId: target, restoreAccess, apply, notify }, error: null }
}

/** `reopen-branch` çıktısı: kuru çalıştırma ve uygulama aynı orta satırları paylaşır. */
export function formatReopenBranchLines(
  result: Extract<ReopenBranchTxResult, { ok: true }>,
  opts: { branchId: string; apply: boolean; restoreAccess: boolean; notify?: boolean }
): string[] {
  const target = `${opts.branchId} | ${result.branchName} · hesap ${result.accountWorkshopId}`
  const lines = [
    opts.apply ? `✅ Şube yeniden açıldı: ${target}` : `KURU ÇALIŞTIRMA (yazılmadı): ${target}`,
    `Şube hakkı: ${result.usedAfter - 1}/${result.limit} → ${result.usedAfter}/${result.limit}`,
    opts.restoreAccess
      ? `${opts.apply ? "Geri açıldı" : "Geri açılacak"}: ${result.reactivated.memberships} üyelik, ${result.reactivated.users} kullanıcı, ${result.reactivated.homes} ana şubesine dönen kullanıcı, ${result.reactivated.links} ekip/personel bağı`
      : "Geri açma kapalı (--no-restore): yalnız sahip erişimi",
    result.ownerCount > 0
      ? `Sahip erişimi: ${result.ownerCount} sahip`
      : "UYARI: hesapta aktif sahip yok; şubeye erişecek kimse kalmaz.",
  ]
  if (opts.apply) lines.push("Denetim kaydı: branch_reopened (source: cli)")
  else lines.push("Uygulamak için --apply ekleyin.")
  if (!opts.notify) lines.push("İş yeri sahibine bildirim gönderilmedi; göndermek için --notify ekleyin.")
  return lines
}

const REOPEN_RECIPIENT_LABELS = { owner: "iş yeri sahibi", workshop: "iş yeri e-postası" } as const

/**
 * `reopen-branch --notify` çıktısı (#1466). Kuru çalıştırmada yalnız alıcı çözülür, hiçbir şey
 * gönderilmez; uygulamada gönderim en-iyi-çabadır (hata fırlatmaz, yeniden açma geri alınmaz).
 */
/** Veritabanı hedefi yalnız `host:port/dbname`; kullanıcı, parola ve sorgu dizesi ASLA basılmaz. */
export function describeDbTarget(url: string | undefined): string {
  try {
    const u = new URL(url ?? "")
    return `${u.hostname}${u.port ? `:${u.port}` : ""}${u.pathname}`
  } catch {
    return "?"
  }
}

/** `getEmailProvider()` ile aynı kural: yalnız resend ve gmail gerçek e-posta gönderir. */
export function isRealEmailProvider(provider: string): boolean {
  return provider === "resend" || provider === "gmail"
}

export async function reopenBranchNotifyLines(
  opts: { apply: boolean; provider: string; appUrl: string; dbUrl?: string },
  deps: {
    /** Sağlayıcı/DB satırı gönderimden ÖNCE basılır (gerçek e-posta gidecekse operatör görsün). */
    print: (line: string) => void
    resolve: () => Promise<BranchReopenRecipient>
    send: () => Promise<
      | { notified: true; to: string; recipientKind: "owner" | "workshop" }
      | { notified: false; reason: string; error?: string }
    >
  }
): Promise<string[]> {
  deps.print(
    `Sağlayıcı: ${opts.provider} · APP_URL: ${opts.appUrl} · DB: ${describeDbTarget(opts.dbUrl)}${isRealEmailProvider(opts.provider) ? "" : " (mock: gerçek e-posta gitmez)"}`
  )
  const lines: string[] = []
  if (!opts.apply) {
    const r = await deps.resolve()
    lines.push(
      r.email
        ? `Bildirim (kuru çalıştırma, gönderilmedi): alıcı ${r.email} (${REOPEN_RECIPIENT_LABELS[r.kind]})`
        : "Bildirim (kuru çalıştırma): alıcı yok"
    )
    return lines
  }
  const warn = (why: string) => `UYARI: bildirim gönderilemedi (${why}); yeniden açma geri alınmadı.`
  try {
    const r = await deps.send()
    lines.push(
      r.notified
        ? `Bildirim gönderildi: ${r.to} (${REOPEN_RECIPIENT_LABELS[r.recipientKind]})`
        : warn(r.reason === "no_recipient" ? "alıcı yok" : (r.error ?? r.reason))
    )
  } catch (e) {
    lines.push(warn(e instanceof Error ? e.message : String(e)))
  }
  return lines
}

const PENDING_CANCELLATIONS_USAGE = "Kullanım: pending-cancellations [--due]"

/** `pending-cancellations` argümanları: yalnız `--due` (vadesi geçmişler); konumsal argüman yok. */
export function parsePendingCancellationsArgs(
  positional: string[],
  flags: string[]
): { filter: PendingCancellationFilter; error: null } | { filter: null; error: string } {
  if (positional.length > 0) return { filter: null, error: `Beklenmeyen argüman: ${positional[0]}\n${PENDING_CANCELLATIONS_USAGE}` }
  let filter: PendingCancellationFilter = "all"
  for (const flag of flags) {
    if (flag === "--due") filter = "due"
    else return { filter: null, error: `Bilinmeyen seçenek: ${flag}\n${PENDING_CANCELLATIONS_USAGE}` }
  }
  return { filter, error: null }
}

const MEMBERSHIP_DRIFT_USAGE =
  "Kullanım: membership-role-drift [--apply | --audit]\n  --apply yalnız EV atölyesi satırlarını (membership.workshopId = User.workshopId, açık şube) User değerine eşitler; şube satırlarına dokunmaz.\n  --audit salt-okunur: tüm üyelikleri en yeni rol-değişikliği denetim kaydıyla kıyaslar; --apply ile birlikte kullanılamaz."

export type MembershipDriftMode = "dry-run" | "apply" | "audit"

/** `membership-role-drift` argümanları: kuru çalıştırma varsayılan; `--apply` ve `--audit` birlikte reddedilir. */
export function parseMembershipDriftArgs(
  positional: string[],
  flags: string[]
): { mode: MembershipDriftMode; error: null } | { mode: null; error: string } {
  if (positional.length > 0) return { mode: null, error: `Beklenmeyen argüman: ${positional[0]}\n${MEMBERSHIP_DRIFT_USAGE}` }
  let apply = false
  let audit = false
  for (const flag of flags) {
    if (flag === "--apply") apply = true
    else if (flag === "--audit") audit = true
    else return { mode: null, error: `Bilinmeyen seçenek: ${flag}\n${MEMBERSHIP_DRIFT_USAGE}` }
  }
  if (apply && audit) return { mode: null, error: `--audit salt-okunurdur, --apply ile birleştirilemez.\n${MEMBERSHIP_DRIFT_USAGE}` }
  return { mode: audit ? "audit" : apply ? "apply" : "dry-run", error: null }
}

const TECHNICIAN_LINK_REPORT_USAGE = "Kullanım: technician-link-report   (salt-okunur; argüman/seçenek almaz, --apply yoktur)"

/** `technician-link-report` argüman almaz: konumsal argüman ve `--apply` dahil her bayrak reddedilir (#1500). */
export function parseTechnicianLinkReportArgs(positional: string[], flags: string[]): { error: string | null } {
  if (positional.length > 0) return { error: `Beklenmeyen argüman: ${positional[0]}\n${TECHNICIAN_LINK_REPORT_USAGE}` }
  if (flags.length > 0) return { error: `Bilinmeyen seçenek: ${flags[0]}\n${TECHNICIAN_LINK_REPORT_USAGE}` }
  return { error: null }
}

const TEAM_LINK_REPORT_USAGE = "Kullanım: team-link-report   (salt-okunur; argüman/seçenek almaz, --apply yoktur)"

/** `team-link-report` argüman almaz: konumsal argüman ve `--apply` dahil her bayrak reddedilir (#1512). */
export function parseTeamLinkReportArgs(positional: string[], flags: string[]): { error: string | null } {
  if (positional.length > 0) return { error: `Beklenmeyen argüman: ${positional[0]}\n${TEAM_LINK_REPORT_USAGE}` }
  if (flags.length > 0) return { error: `Bilinmeyen seçenek: ${flags[0]}\n${TEAM_LINK_REPORT_USAGE}` }
  return { error: null }
}

/** Bekleyen iptal çıktısı: hesap başına bir başlık, girdi başına bir satır; boşsa tek satır. */
export function formatPendingCancellationLines(accounts: readonly PendingCancellationAccountRows[]): string[] {
  if (accounts.length === 0) return ["Bekleyen iptal yok."]
  const lines: string[] = []
  let entries = 0
  for (const account of accounts) {
    lines.push(`${account.id}  | ${account.name}`)
    for (const row of account.rows) {
      entries += 1
      lines.push(
        `  ${row.name}${row.key === "multiBranch" ? ` (${row.effectiveQuantity} hak)` : ""} · ${ADMIN_ADDON_CANCELLATION_STATE_LABELS[row.state]} · kapanış ${istanbulDayKey(row.effectiveAt)}`
      )
    }
  }
  lines.push(`Toplam: ${accounts.length} hesap, ${entries} iptal.`)
  return lines
}

/** Mevcut ve hedef listeden değişiklik planı; boş fark = yazılacak bir şey yok. */
export function planAddonsChange(current: readonly string[], next: readonly string[]): AddonsDiff & { noop: boolean } {
  const diff = diffAddons(current, next)
  return { ...diff, noop: diff.added.length === 0 && diff.removed.length === 0 }
}

/** Resolve a workshop by its id or by an owner's e-mail. */
async function resolveWorkshopId(idOrEmail: string): Promise<string | null> {
  const byId = await prisma.workshop.findUnique({ where: { id: idOrEmail }, select: { id: true } })
  if (byId) return byId.id
  const user = await prisma.user.findUnique({
    where: { email: idOrEmail.toLowerCase() },
    select: { workshopId: true },
  })
  return user?.workshopId ?? null
}

async function list() {
  const workshops = await prisma.workshop.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      approvalStatus: true,
      subscriptionStatus: true,
      planTier: true,
      trialEndsAt: true,
      currentPeriodEnd: true,
      requestedPlanTier: true,
      extraSeats: true,
      createdAt: true,
      closedAt: true,
      users: { select: { email: true }, take: 1, orderBy: { createdAt: "asc" } },
    },
  })
  if (workshops.length === 0) {
    console.log("Hiç iş yeri yok.")
    return
  }
  for (const w of workshops) {
    const owner = w.users[0]?.email ?? "—"
    const trial = w.trialEndsAt ? w.trialEndsAt.toISOString().slice(0, 10) : "—"
    // Ücretli dönem sonu erişim kapısının kendisi (getPlanState:
    // status=active && now > currentPeriodEnd → subscription_expired), o yüzden
    // listede görünmesi şart: geçmiş bir tarih ⛔ ile işaretlenir.
    const period = w.currentPeriodEnd
      ? `  abone→${w.currentPeriodEnd.toISOString().slice(0, 10)}${w.currentPeriodEnd.getTime() < Date.now() ? " ⛔" : ""}`
      : ""
    const req = w.requestedPlanTier ? `  ⬆ TALEP:${w.requestedPlanTier}` : ""
    const seats = w.extraSeats > 0 ? `  +${w.extraSeats}koltuk` : ""
    const closed = w.closedAt ? `  ${closedBranchTag(istanbulDayKey(w.closedAt))}` : ""
    console.log(
      `${w.id}  ${w.approvalStatus.padEnd(8)} ${w.subscriptionStatus.padEnd(9)} ${w.planTier.padEnd(8)} trial→${trial}${period}${seats}  ${owner}  | ${w.name}${req}${closed}`
    )
  }
}

async function approve(idOrEmail: string) {
  const id = await resolveWorkshopId(idOrEmail)
  if (!id) return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  const now = new Date()
  await prisma.$transaction(async (tx) => {
    // #1050: şube onayı yalnız approvalStatus'u değiştirir; paket hesaptan devralınır.
    const accountId = await lockAccountOfWorkshopTx(tx, id)
    if (accountId !== id) {
      await approveBranchInheritingPlanTx(tx, id, accountId)
      return
    }
    await tx.workshop.update({
      where: { id },
      data: {
        approvalStatus: "approved",
        subscriptionStatus: "trialing",
        trialStartedAt: now,
        trialEndsAt: computeTrialEnd(now),
      },
    })
    // #1050: hesap atölyesinin dönemi şubelere yazılır.
    await syncBranchPlanIfAccountTx(tx, id)
  })
  console.log(`✅ Onaylandı: ${id} — ${TRIAL_BUSINESS_DAYS} iş günlük deneme başladı (bitiş: ${computeTrialEnd(now).toISOString().slice(0, 10)}).`)
}

async function reject(idOrEmail: string) {
  const id = await resolveWorkshopId(idOrEmail)
  if (!id) return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  await prisma.workshop.update({ where: { id }, data: { approvalStatus: "rejected" } })
  console.log(`🚫 Reddedildi: ${id}`)
}

async function setPlan(idOrEmail: string, tier: string, status: string, options: PaidPeriodOptions) {
  if (!TIERS.includes(tier as Tier)) return fail(`Geçersiz paket: ${tier} (${TIERS.join(", ")})`)
  if (!STATUSES.includes(status as Status)) return fail(`Geçersiz durum: ${status} (${STATUSES.join(", ")})`)
  const period = resolvePaidPeriod(new Date(), options)
  // getPlanState currentPeriodEnd'e YALNIZ status=active iken bakar; başka bir
  // durumla dönem yazmak sessizce etkisiz kalır, o yüzden erken reddediyoruz.
  if (period && status !== "active") {
    return fail(`--cycle / --ends-in yalnız "active" durumuyla anlamlı (verilen: ${status}).`)
  }
  const id = await resolveWorkshopId(idOrEmail)
  if (!id) return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  // #1050: paket hesap atölyesine aittir; şubeye doğrudan yazılmaz.
  const account = await resolveAccount(id)
  if (account && account.accountId !== id) {
    return fail(`Bu iş yeri bir şube; paketi hesap atölyesinden ayarlayın: ${account.accountId}`)
  }
  await prisma.$transaction(async (tx) => {
    await lockAccountThenBranchesTx(tx, id)
    await tx.workshop.update({
      where: { id },
      data: {
        planTier: tier as Tier,
        subscriptionStatus: status as Status,
        approvalStatus: "approved",
        // Activation fulfils any pending upgrade request.
        requestedPlanTier: null,
        planRequestedAt: null,
        ...(period ?? {}),
      },
    })
    // #1050: hesap atölyesinin paketi/dönemi şubelere yazılır.
    await syncBranchPlanIfAccountTx(tx, id)
  })
  const periodNote = period
    ? ` — ${period.billingCycle}, dönem sonu ${period.currentPeriodEnd.toISOString().slice(0, 10)}`
    : ""
  console.log(`✅ Plan güncellendi: ${id} → ${tier} / ${status}${periodNote}`)
}

async function setSeats(idOrEmail: string, nStr: string) {
  const n = Number.parseInt(nStr, 10)
  if (Number.isNaN(n) || n < 0) return fail(`Geçersiz koltuk sayısı: ${nStr}`)
  const id = await resolveWorkshopId(idOrEmail)
  if (!id) return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  await prisma.workshop.update({ where: { id }, data: { extraSeats: n } })
  console.log(`✅ Ek koltuk güncellendi: ${id} → +${n} ek koltuk`)
}

/** Kuruluşun müşteri atölyeleri ve hesap atölyesi (`pickAccountWorkshopId` ile aynı kural). */
async function resolveAccount(id: string) {
  const self = await prisma.workshop.findUnique({ where: { id }, select: { id: true, organizationId: true } })
  if (!self) return null
  const rows = self.organizationId
    ? await prisma.workshop.findMany({
        where: { organizationId: self.organizationId, kind: "customer" },
        select: { id: true, createdAt: true, closedAt: true },
      })
    : []
  const accountId = rows.length > 0 ? pickAccountWorkshopId(rows) : self.id
  // #1191: kullanılan şube hakkı yalnız açık şubelerden; kapalılar ayrı sayılır.
  const counts = rows.length > 0 ? splitBranchCounts(rows) : { open: 1, closed: 0 }
  return { accountId, openCount: counts.open, closedCount: counts.closed }
}

async function setBranchSlots(idOrEmail: string, nStr: string, apply: boolean) {
  const n = Number(nStr)
  if (!Number.isInteger(n) || n < 0 || n > MAX_EXTRA_BRANCH_SLOTS) {
    return fail(`Geçersiz ek şube hakkı: ${nStr} (0–${MAX_EXTRA_BRANCH_SLOTS})`)
  }
  const id = await resolveWorkshopId(idOrEmail)
  if (!id) return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  const account = await resolveAccount(id)
  if (!account) return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  const current = await prisma.workshop.findUnique({
    where: { id: account.accountId },
    select: { extraBranchSlots: true, paidBranchSlots: true, addons: true, addonCancellations: true },
  })
  if (!current) return fail(`Hesap atölyesi bulunamadı: ${account.accountId}`)
  const paid = clampPaidBranchSlots(current.paidBranchSlots, n)
  const summary = `${account.accountId}: ek şube hakkı ${current.extraBranchSlots} → ${n} (ücretli ${current.paidBranchSlots} → ${paid}; kullanılan ${Math.max(0, account.openCount - 1)}; ${BRANCH_STATUS_LABELS.closed.toLocaleLowerCase("tr-TR")} şube: ${account.closedCount})`
  if (!apply) {
    // #1174: kuru çalıştırma da bekleyen ek şube iptalinin nasıl kırpılacağını gösterir.
    const preview = pruneBranchSlotCancellation(
      parseAddonCancellations(current.addonCancellations),
      currentPaidBranchSlots({ addons: current.addons, paidBranchSlots: paid, extraBranchSlots: n }),
    )
    return console.log(
      `KURU ÇALIŞTIRMA (yazılmadı):\n${summary}\n${branchSlotCancellationText(preview.branchSlot)}\nUygulamak için --apply ekleyin.`,
    )
  }
  const branchSlot = await prisma.$transaction(async (tx) => {
    await lockAccountThenBranchesTx(tx, account.accountId)
    // #1174: bekleyen ek şube iptali kilit altında okunur ve yeni ücretli hakka kırpılır (0 = silinir).
    const locked = await tx.workshop.findUnique({
      where: { id: account.accountId },
      select: { paidBranchSlots: true, addons: true, addonCancellations: true },
    })
    const lockedPaid = clampPaidBranchSlots(locked?.paidBranchSlots ?? current.paidBranchSlots, n)
    const prune = pruneBranchSlotCancellation(
      parseAddonCancellations(locked?.addonCancellations),
      currentPaidBranchSlots({ addons: locked?.addons ?? [], paidBranchSlots: lockedPaid, extraBranchSlots: n }),
    )
    await tx.workshop.update({
      where: { id: account.accountId },
      data: {
        extraBranchSlots: n,
        paidBranchSlots: lockedPaid,
        ...(prune.changed ? { addonCancellations: addonCancellationsColumn(prune.kept) } : {}),
      },
    })
    await tx.auditLog.create({
      data: {
        workshopId: account.accountId,
        actorUserId: null,
        entityType: "Workshop",
        entityId: account.accountId,
        action: "admin_branch_slots_set",
        metadataJson: JSON.stringify({
          before: current.extraBranchSlots,
          after: n,
          paidBranchSlotsRemoved: (locked?.paidBranchSlots ?? current.paidBranchSlots) - lockedPaid,
          source: "cli",
          ...(prune.branchSlot ? { branchSlotCancellation: prune.branchSlot } : {}),
        }),
      },
    })
    return prune.branchSlot
  })
  console.log(`✅ ${summary}`)
  if (branchSlot) console.log(`   ${branchSlotCancellationText(branchSlot)}`)
}

function branchSlotCancellationText(branchSlot: { before: number; after: number } | null): string {
  if (!branchSlot) return "Bekleyen ek şube iptali değişmez."
  return branchSlot.after > 0
    ? `Bekleyen ek şube iptali ${branchSlot.before} → ${branchSlot.after} hakka kırpılır.`
    : `Bekleyen ek şube iptali (${branchSlot.before} hak) silinir.`
}

export type SyncBranchesArgs = { target: string; apply: boolean } | { all: true }

/** `sync-branches` argümanları: toplu yazım yoktur, `--all` yalnız okur (#1126). */
export function parseSyncBranchesArgs(
  target: string | undefined,
  flags: string[]
): { args: SyncBranchesArgs; error: null } | { args: null; error: string } {
  const usage = "Kullanım: sync-branches <workshopId|ownerEmail> [--apply] | sync-branches --all"
  let apply = false
  let all = false
  for (const flag of flags) {
    if (flag === "--apply") apply = true
    else if (flag === "--all") all = true
    else return { args: null, error: `Bilinmeyen seçenek: ${flag}` }
  }
  if (all) {
    if (apply) {
      return {
        args: null,
        error: "Toplu yazım yok: kilitli şubeleri hesap hesap `sync-branches <hesap> --apply` ile onarın.",
      }
    }
    if (target !== undefined) return { args: null, error: `--all ile hesap verilemez. ${usage}` }
    return { args: { all: true }, error: null }
  }
  if (target === undefined) return { args: null, error: usage }
  return { args: { target, apply }, error: null }
}

/**
 * Hesap aktifken kilitli kalan şubeleri onarır (#1108 ile aynı kural). Kilitlemeyen
 * ayrışma (şubenin kendi daha uzun dönemi, Lite hakkı) korunur (#1128).
 */
async function syncBranches(idOrEmail: string, apply: boolean) {
  const id = await resolveWorkshopId(idOrEmail)
  if (!id) return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  const account = await resolveAccount(id)
  if (!account) return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  const accountRow = await prisma.workshop.findUnique({ where: { id: account.accountId } })
  if (!accountRow?.organizationId) return console.log("Kuruluş yok; şube yok.")
  const branches = await prisma.workshop.findMany({
    where: { organizationId: accountRow.organizationId, kind: "customer", id: { not: account.accountId } },
    orderBy: { id: "asc" },
  })
  const classified = branches.map((b) => ({ b, ...classifyBranchDrift({ branch: b, account: accountRow }) }))
  const drifted = classified.filter((c) => c.kind !== "in_sync")
  if (drifted.length === 0) return console.log(`Ayrışma yok (${branches.length} şube).`)
  const describe = ({ b, kind, changed }: (typeof drifted)[number]) => {
    const values = changed.map((f) => `${f} ${String(b[f])} → ${String(accountRow[f])}`).join("; ")
    const verdict =
      kind === "locked_healable"
        ? "ONARILACAK"
        : kind === "locked_unhealable"
          ? "onarılamaz (hesap Lite hakkı devralınmaz)"
          : kind === "account_locked"
            ? "hesap da kilitli (önce hesabı açın)"
            : "korunuyor (#1128)"
    return `${b.id}: ${verdict} — ${values}`
  }
  if (!apply) {
    return console.log(`KURU ÇALIŞTIRMA (yazılmadı):\n${drifted.map(describe).join("\n")}\nUygulamak için --apply ekleyin (yalnız ONARILACAK şubeler yazılır).`)
  }
  // Yalnız onarılabilir şubeler döngüye girer (sorgu başına ~80 ms tünel; onarım kilit altında yeniden doğrular).
  const healableIds = classified.filter((c) => c.kind === "locked_healable").map((c) => c.b.id)
  const results = await prisma.$transaction(
    async (tx) => {
      await lockAccountThenBranchesTx(tx, account.accountId, healableIds)
      const out: { id: string; result: Awaited<ReturnType<typeof healLapsedBranchTx>> }[] = []
      for (const branchId of healableIds) {
        out.push({ id: branchId, result: await healLapsedBranchTx(tx, branchId, { actorUserId: null, source: "cli" }) })
      }
      return out
    },
    { timeout: 30_000 },
  )
  const healed = results.flatMap(({ id: branchId, result }) =>
    result.healed ? [`${branchId}: [${result.changed.join(", ")}]`] : [],
  )
  const skipped = new Map<string, number>()
  for (const { result } of results) {
    if (result.healed || branchHealSucceeded(result)) continue
    skipped.set(result.reason, (skipped.get(result.reason) ?? 0) + 1)
  }
  const skippedNote = [...skipped].map(([reason, n]) => `${reason}=${n}`).join(", ")
  console.log(
    `✅ ${healed.length} şube onarıldı${healed.length ? `:\n${healed.join("\n")}` : ""}` +
      `\nOnarılmayan: ${drifted.length - healed.length}${skippedNote ? ` (${skippedNote})` : ""} — kilitlemeyen ayrışma korunur (#1128)`,
  )
}

/** Tüm kuruluşları salt-okunur tarar; ad/e-posta yazmaz (#1126). */
async function scanAllBranches() {
  const rows = await prisma.workshop.findMany({
    where: { kind: "customer", organizationId: { not: null } },
    select: {
      id: true,
      organizationId: true,
      createdAt: true,
      approvalStatus: true,
      liteFreeGrantedAt: true,
      planTier: true,
      subscriptionStatus: true,
      billingCycle: true,
      currentPeriodEnd: true,
      trialStartedAt: true,
      trialEndsAt: true,
    },
  })
  console.log(formatDriftReport(scanOrgBranchDrift(rows)).join("\n"))
}

async function listAddons(idOrEmail?: string) {
  const id = idOrEmail ? await resolveWorkshopId(idOrEmail) : undefined
  if (idOrEmail && !id) return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  const workshops = await prisma.workshop.findMany({
    where: id ? { id } : undefined,
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, addons: true },
  })
  for (const w of workshops) {
    const addons = normalizeAddons(w.addons)
    console.log(`${w.id}  ${addons.length ? addons.join(",") : "—"}  | ${w.name}`)
  }
}

/** Bekleyen dönem sonu iptali olan hesaplar (#1213). SALT OKUNUR: hiçbir yazma yok; sınıflandırma admin panelindeki listeyle aynı yardımcıdan. */
async function pendingCancellations(filter: PendingCancellationFilter) {
  const accounts = await prisma.workshop.findMany(PENDING_CANCELLATION_ACCOUNT_QUERY)
  console.log(formatPendingCancellationLines(listPendingAddonCancellations(accounts, new Date(), filter)).join("\n"))
}

/** Çift bağlı / atölye dışı personel bağları (#1500). SALT OKUNUR; yalnız kimlik basar. */
async function technicianLinkReport() {
  const rows = await prisma.user.findMany(TECHNICIAN_LINK_QUERY)
  const { duplicates, crossWorkshop } = selectTechnicianLinkIssues(rows)
  for (const d of duplicates) console.log(`technician ${d.technicianId} | users ${d.userIds.join(", ")}`)
  for (const c of crossWorkshop) {
    console.log(`user ${c.userId} | workshop ${c.userWorkshopId} | technician ${c.technicianId} | technician workshop ${c.technicianWorkshopId}`)
  }
  const userCount = duplicates.reduce((n, d) => n + d.userIds.length, 0)
  console.log(`SALT-OKUNUR: ${duplicates.length} çift bağlı personel kaydı (${userCount} kullanıcı), ${crossWorkshop.length} atölye dışı bağ.`)
}

/** Kapalı şubeden kalan bayat ekip/personel bağları (#1512). SALT OKUNUR; yalnız kimlik basar. */
async function teamLinkReport() {
  const rows = await prisma.user.findMany(STALE_BRANCH_LINK_QUERY)
  const { teams, technicians } = selectStaleBranchLinks(rows)
  const state = (l: { isActive: boolean }) => (l.isActive ? "active" : "inactive")
  for (const t of teams) console.log(`user ${t.userId} | workshop ${t.userWorkshopId} | ${state(t)} | team ${t.teamId} | closed branch ${t.branchId}`)
  for (const t of technicians) {
    console.log(`user ${t.userId} | workshop ${t.userWorkshopId} | ${state(t)} | technician ${t.technicianId} | closed branch ${t.branchId}`)
  }
  const activeUsers = new Set([...teams, ...technicians].filter((l) => l.isActive).map((l) => l.userId)).size
  console.log(`Etkilenen aktif kullanıcı: ${activeUsers}`)
  console.log(`SALT-OKUNUR: ${teams.length} bayat ekip bağı, ${technicians.length} bayat personel bağı.`)
}

async function membershipRoleDrift(mode: MembershipDriftMode) {
  if (mode === "audit") return membershipRoleAudit()
  const apply = mode === "apply"
  const rows = await prisma.workshopMembership.findMany(MEMBERSHIP_DRIFT_QUERY)
  const drift = selectMembershipDrift(rows)
  if (drift.length === 0) return console.log("Kayma yok.")
  for (const d of drift) {
    console.log(
      `${d.id} | user ${d.userId} | workshop ${d.workshopId} | ${d.from.role}/${d.from.isActive ? "aktif" : "pasif"} → ${d.to.role}/${d.to.isActive ? "aktif" : "pasif"}`
    )
  }
  if (!apply) {
    console.log(`KURU ÇALIŞTIRMA (yazılmadı): ${drift.length} üyelik. Uygulamak için --apply ekleyin.`)
    return
  }
  // Okunan değerler `where`de: okumadan sonra değişen satır atlanır (bayat yazımı önler).
  let repaired = 0
  let skipped = 0
  for (const d of drift) {
    const done = await prisma.$transaction(async (tx) => {
      const { count } = await tx.workshopMembership.updateMany({
        where: { id: d.id, userId: d.userId, workshopId: d.workshopId, role: d.from.role, isActive: d.from.isActive },
        data: { role: d.to.role, isActive: d.to.isActive },
      })
      if (count === 0) return false
      await tx.auditLog.create({
        data: {
          workshopId: d.workshopId,
          actorUserId: null,
          entityType: "WorkshopMembership",
          entityId: d.id,
          action: "membership_drift_repaired",
          metadataJson: JSON.stringify({ from: d.from, to: d.to, source: "cli" }),
        },
      })
      return true
    })
    if (done) repaired++
    else skipped++
  }
  console.log(`${repaired} üyelik User değerlerine eşitlendi, ${skipped} satır atlandı (okumadan sonra değişti).`)
}

/** `--audit`: salt-okunur; ev dışı (şube) bayat satırları denetim kaydından bulur. */
async function membershipRoleAudit() {
  const [memberships, entries] = await Promise.all([
    prisma.workshopMembership.findMany({
      where: { workshop: { closedAt: null } },
      select: { id: true, userId: true, workshopId: true, role: true },
    }),
    prisma.auditLog.findMany({
      where: { entityType: "User", action: { in: [...ROLE_AUDIT_ACTIONS] } },
      select: { workshopId: true, entityId: true, action: true, metadataJson: true, createdAt: true },
    }),
  ])
  const mismatches = selectAuditMismatches(memberships, entries)
  if (mismatches.length === 0) return console.log("Denetim kaydıyla uyuşmazlık yok.")
  for (const m of mismatches) {
    console.log(
      `${m.membershipId} | user ${m.userId} | workshop ${m.workshopId} | denetim: ${m.auditRole} (${m.auditAt.toISOString()}) | üyelik: ${m.membershipRole}`
    )
  }
  console.log(`SALT-OKUNUR: ${mismatches.length} uyuşmazlık. Düzeltme otomatik değil; her satır elle incelenmeli.`)
}

async function setAddons(idOrEmail: string, args: SetAddonsArgs) {
  const id = await resolveWorkshopId(idOrEmail)
  if (!id) return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  // Ek özellikler hesap başınadır (#829): organizasyonun tüm müşteri şubelerine yayılır.
  const targets = await resolveAddonTargets(prisma as unknown as AddonTargetClient, id)
  if (!targets) return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  const plan = planAddonFanOut(targets, args.addons)
  const after = normalizeAddons(args.addons)
  if (plan.noop) return console.log(`Değişiklik yok: ${plan.workshopIds.join(",")} (${after.join(",") || "—"})`)
  const summarize = (entries: typeof plan.entries) =>
    entries
      .map(({ id: wid, diff }) => `${wid}: +[${diff.added.join(",")}] -[${diff.removed.join(",")}] → [${diff.after.join(",")}]`)
      .join("\n")
  const summary = summarize(plan.entries)
  if (!args.apply) {
    console.log(`KURU ÇALIŞTIRMA (yazılmadı):\n${summary}\nUygulamak için --apply ekleyin.`)
    return
  }
  // Kilit + okuma + yazım tek interaktif transaction'da (aktivasyonla aynı kilit sırası).
  const result = await prisma.$transaction((tx) =>
    applyAdminAddonsTx(tx, { workshopId: id, next: after, actorUserId: null, source: "cli" }),
  )
  if (result.status === "not_found") return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  if (result.status === "noop") return console.log(`Değişiklik yok: ${result.plan.workshopIds.join(",")} (${after.join(",") || "—"})`)
  // Özet kilitten sonra okunan (kesin) plandan yazılır.
  console.log(`✅ Ek özellikler güncellendi:\n${summarize(result.plan.entries)}`)
}

/** Kuru çalıştırmada işlemi geri almak için fırlatılır; sonuç taşınır. */
class DryRunRollback<T> extends Error {
  constructor(readonly result: T) {
    super("dry-run")
  }
}

/**
 * Bekleyen dönem sonu iptalini kaldırır (#1194). Gövde, admin panelindeki
 * eylemle aynı `clearAddonCancellationTx`'tir. Kuru çalıştırma da aynı yolu bir
 * işlemde koşturup GERİ ALIR (önizleme = uygulama sonucu). Kiracıya e-posta
 * GİTMEZ; bildirim yalnız admin panelindedir.
 */
async function clearCancellation(idOrEmail: string, args: ClearCancellationArgs) {
  const id = await resolveWorkshopId(idOrEmail)
  if (!id) return fail(`İş yeri bulunamadı: ${idOrEmail}`)
  const now = new Date()
  let result: ClearAddonCancellationResult
  try {
    result = await prisma.$transaction(async (tx) => {
      const r = await clearAddonCancellationTx(tx, { workshopId: id, key: args.key, actorUserId: null, source: "cli", now })
      if (!args.apply && r.ok) throw new DryRunRollback(r)
      return r
    })
  } catch (e) {
    if (!(e instanceof DryRunRollback)) throw e
    result = (e as DryRunRollback<ClearAddonCancellationResult>).result
  }
  if (!result.ok) {
    const expiredHint = result.error.includes("Bekleyen bir ödeme")
      ? "\n   Süresi dolmuş bir ek özellik siparişi de buna neden olabilir; admin panelindeki iptal kaldırma eylemi ya da faturalama cron'u onu serbest bırakır."
      : ""
    return fail(result.error + expiredHint)
  }
  const { row, accountWorkshopId } = result
  console.log(
    `${args.apply ? "✅ İptal kaldırıldı" : "KURU ÇALIŞTIRMA"}: ${accountWorkshopId} · ${row.name} · ${ADMIN_ADDON_CANCELLATION_STATE_LABELS[row.state]} · kapanış ${row.effectiveAt.toISOString().slice(0, 10)}` +
      (row.key === "multiBranch" ? ` · ${row.effectiveQuantity} hak` : "")
  )
  if (!args.apply) console.log("Değişiklik yapılmadı. Uygulamak için --apply ekleyin.")
  console.log("İş yeri sahibine bildirim gönderilmedi (CLI).")
}

/**
 * Kapalı şubeyi yeniden açar (#1216). Gövde, admin panelindeki eylemle aynı
 * `reopenBranchTx`'tir (kilit sırası #1127, şube hakkı kuralı). Kuru çalıştırma da aynı
 * yolu bir işlemde koşturup GERİ ALIR. Denetim kaydı `source: "cli"`; e-posta yalnız
 * `--notify` ile ve işlem tamamlandıktan SONRA gider (kuru çalıştırmada hiç gitmez, #1466).
 */
async function reopenBranchCli(args: ReopenBranchArgs) {
  const now = new Date()
  let result: ReopenBranchTxResult
  try {
    result = await prisma.$transaction(async (tx) => {
      const r = await reopenBranchTx(tx, {
        branchId: args.branchId,
        restoreAccess: args.restoreAccess,
        actorUserId: null,
        source: "cli",
        now,
      })
      if (!args.apply && r.ok) throw new DryRunRollback(r)
      return r
    })
  } catch (e) {
    if (!(e instanceof DryRunRollback)) throw e
    result = (e as DryRunRollback<ReopenBranchTxResult>).result
  }
  if (!result.ok) return fail(result.error)
  console.log(formatReopenBranchLines(result, args).join("\n"))
  if (!args.notify) return
  const accountWorkshopId = result.accountWorkshopId
  const branchName = result.branchName
  const lines = await reopenBranchNotifyLines(
    {
      apply: args.apply,
      provider: process.env.EMAIL_PROVIDER || "mock",
      appUrl: process.env.APP_URL || "http://localhost:3001",
      dbUrl: process.env.DATABASE_URL,
    },
    {
      print: (line) => console.log(line),
      resolve: async () => {
        const ws = await prisma.workshop.findUnique({ where: { id: accountWorkshopId }, select: { email: true } })
        return resolveBranchReopenRecipient(prisma, accountWorkshopId, ws?.email ?? null)
      },
      send: async () => {
        // Dinamik: e-posta zinciri (`@/` takma adları) yalnız --notify --apply yolunda yüklenir.
        // `@/lib/db` bu yolda yüklenir ama ASLA sorgulanmaz (kayıt aşağıda CLI istemcisiyle
        // yazılır); `sendEmailDirect` içine sorgu girerse bu bir CLI gerilemesi sayılmalıdır.
        const { notifyBranchReopened } = await import("../src/lib/admin/branch-reopen-notice")
        return notifyBranchReopened(prisma, { accountWorkshopId, branchName }, {
          log: async (entry) => {
            await prisma.communicationLog.create({
              data: {
                workshopId: entry.workshopId,
                type: "email",
                provider: process.env.EMAIL_PROVIDER || "mock",
                recipient: entry.recipient,
                status: entry.status,
                internal: entry.internal,
                templateKey: entry.templateKey,
                entityType: null,
                entityId: null,
                errorMessage: entry.errorMessage,
                providerId: entry.providerId,
              },
            })
          },
        })
      },
    }
  )
  console.log(lines.join("\n"))
}

function fail(msg: string) {
  console.error(`❌ ${msg}`)
  process.exitCode = 1
}

async function main() {
  const argv = process.argv.slice(2)
  // İlk `--` bayrağından itibarası bayrak bölgesi. Bayrakları tek tek
  // süzmek yerine bölmek şart: `--cycle yearly`'de "yearly" bir DEĞER, konumsal
  // argüman değil — süzülseydi status sanılıp "geçersiz durum" hatası verirdi.
  const flagStart = argv.findIndex((a) => a.startsWith("--"))
  const positional = flagStart === -1 ? argv : argv.slice(0, flagStart)
  const flags = flagStart === -1 ? [] : argv.slice(flagStart)
  const [cmd, arg, tier, status] = positional
  switch (cmd) {
    case "list":
      await list()
      break
    case "approve":
      if (!arg) return fail("Kullanım: approve <workshopId|ownerEmail>")
      await approve(arg)
      break
    case "reject":
      if (!arg) return fail("Kullanım: reject <workshopId|ownerEmail>")
      await reject(arg)
      break
    case "set-plan": {
      if (!arg || !tier)
        return fail(
          "Kullanım: set-plan <workshopId|ownerEmail> <tier> [status] [--cycle monthly|yearly] [--ends-in <gün>]"
        )
      const parsed = parsePaidPeriodFlags(flags)
      // `options === null` üzerinden daraltıyoruz: `error` string olduğu için
      // doğruluk kontrolü TS'te ayrımı yapmıyor (boş dize de string'dir).
      if (parsed.options === null) return fail(parsed.error)
      await setPlan(arg, tier, status || "active", parsed.options)
      break
    }
    case "set-seats":
      if (!arg || tier === undefined) return fail("Kullanım: set-seats <workshopId|ownerEmail> <ek_koltuk_sayısı>")
      await setSeats(arg, tier)
      break
    case "branch-slots":
      if (!arg || tier === undefined) return fail("Kullanım: branch-slots <workshopId|ownerEmail> <ek_şube_hakkı> [--apply]")
      await setBranchSlots(arg, tier, flags.includes("--apply"))
      break
    case "sync-branches": {
      const parsed = parseSyncBranchesArgs(arg, flags)
      if (parsed.args === null) return fail(parsed.error)
      if ("all" in parsed.args) await scanAllBranches()
      else await syncBranches(parsed.args.target, parsed.args.apply)
      break
    }
    case "addons":
      await listAddons(arg)
      break
    case "set-addons": {
      const parsed = parseSetAddonsArgs(tier, flags)
      if (!arg || parsed.args === null) return fail(parsed.error ?? "Kullanım: set-addons <workshopId|ownerEmail> <özellik,özellik|none> [--apply]")
      await setAddons(arg, parsed.args)
      break
    }
    case "clear-cancellation": {
      const parsed = parseClearCancellationArgs(tier, flags)
      if (!arg || parsed.args === null) return fail(parsed.error ?? CLEAR_CANCELLATION_USAGE)
      await clearCancellation(arg, parsed.args)
      break
    }
    case "reopen-branch": {
      const parsed = parseReopenBranchArgs(arg, [...positional.slice(2), ...flags])
      if (parsed.args === null) return fail(parsed.error)
      await reopenBranchCli(parsed.args)
      break
    }
    case "pending-cancellations": {
      const parsed = parsePendingCancellationsArgs(positional.slice(1), flags)
      if (parsed.filter === null) return fail(parsed.error)
      await pendingCancellations(parsed.filter)
      break
    }
    case "membership-role-drift": {
      const parsed = parseMembershipDriftArgs(positional.slice(1), flags)
      if (parsed.mode === null) return fail(parsed.error)
      await membershipRoleDrift(parsed.mode)
      break
    }
    case "technician-link-report": {
      const parsed = parseTechnicianLinkReportArgs(positional.slice(1), flags)
      if (parsed.error !== null) return fail(parsed.error)
      await technicianLinkReport()
      break
    }
    case "team-link-report": {
      const parsed = parseTeamLinkReportArgs(positional.slice(1), flags)
      if (parsed.error !== null) return fail(parsed.error)
      await teamLinkReport()
      break
    }
    default:
      console.log(
        [
          "BakimX workshop-admin",
          "  list",
          "  approve   <workshopId|ownerEmail>",
          "  reject    <workshopId|ownerEmail>",
          "  set-plan  <workshopId|ownerEmail> <starter|pro|premium> [active|trialing|past_due|canceled]",
          "              [--cycle monthly|yearly]  ücretli dönemi de yaz (bitiş = şimdi + 1 ay/yıl)",
          "              [--ends-in <gün>]         dönem sonunu elle ayarla (0/negatif = süresi dolmuş)",
          "  set-seats <workshopId|ownerEmail> <ek_koltuk_sayısı>",
          "  branch-slots <workshopId|ownerEmail> <ek_şube_hakkı> [--apply]   hesabın ek şube hakkı (kuru çalıştırma varsayılan)",
          "  sync-branches <workshopId|ownerEmail> [--apply]   hesap aktifken kilitli şubeyi onar (kuru çalıştırma varsayılan; kilitlemeyen ayrışma korunur)",
          "  sync-branches --all   tüm kuruluşları salt-okunur tara (--apply yok; kimlik + alan adı çıktısı)",
          "  addons    [workshopId|ownerEmail]   ek özellikleri listele",
          `  set-addons <workshopId|ownerEmail> <${ADDON_FEATURES.join(",")}|none> [--apply]`,
          "              --apply olmadan yalnız planı yazdırır (kuru çalıştırma)",
          "  clear-cancellation <workshopId|ownerEmail> <vinLookup|ocrIntake|multiBranch> [--apply]",
          "              bekleyen dönem sonu iptalini kaldırır (kuru çalıştırma varsayılan; denetim kaydı yazar, e-posta GÖNDERMEZ)",
          "  reopen-branch <branchWorkshopId> [--no-restore] [--notify] [--apply]",
          "              kapalı şubeyi yeniden açar (kuru çalıştırma varsayılan; admin paneliyle aynı kural, denetim kaydı source: cli; e-posta yalnız --notify ile, işlemden sonra; kuru çalıştırmada yalnız alıcıyı yazar)",
          "              test/geçici veritabanlarında EMAIL_PROVIDER=mock ile çalıştırın (--notify --apply gerçek sağlayıcıyla gerçek e-posta gönderir)",
          "  technician-link-report   çift bağlı / atölye dışı personel bağları (salt-okunur; yalnız kimlik; argüman almaz)",
          "  team-link-report   kapalı şubeden kalan bayat ekip/personel bağları (salt-okunur; yalnız kimlik; argüman almaz)",
          "  membership-role-drift [--apply | --audit]   ev atölyesi üyeliği ≠ User.role/isActive raporu (kuru çalıştırma varsayılan; --apply YALNIZ ev satırlarını User'a eşitler; --audit salt-okunur, tüm üyelikleri denetim kaydıyla kıyaslar)",
          "  pending-cancellations [--due]   bekleyen dönem sonu iptallerini listele (salt-okunur; --due = yalnız vadesi geçmişler)",
          "",
          "Örnek: bun run workshop set-plan usta@atolye.com pro active --cycle yearly",
          "Örnek: bun run workshop set-addons usta@atolye.com vinLookup,eInvoice --apply",
          "Örnek: bun run workshop set-plan usta@atolye.com pro active --cycle monthly --ends-in 3",
        ].join("\n")
      )
  }
}

// Testler saf yardımcıları import edebilsin diye: yalnız doğrudan
// çalıştırıldığında koş (bkz. scripts/prod-reset.ts'teki aynı desen).
if (process.argv[1]?.endsWith("workshop-admin.ts")) {
  main()
    .catch((e) => {
      console.error(e)
      process.exit(1)
    })
    .finally(async () => {
      await prisma.$disconnect()
    })
}
