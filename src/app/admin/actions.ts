"use server"

import { dropForeignPendingEmailVerification } from "@/lib/member-email-verification-cleanup"
import { revalidatePath } from "next/cache"
import { requireAdminCapability } from "@/lib/admin"
import { prisma } from "@/lib/db"
import { AuditLogAction } from "@/lib/audit"
import { planActivationAuditMetadata } from "@/lib/admin/plan-activation-audit"
import { resolveManualActivationPeriod } from "@/lib/admin/manual-plan-activation"
import { manualPlanActivationSchema } from "@/lib/validations/plan-activation"
import { ADDON_OCR_FAIR_USE_LIMIT, computeTrialEnd, hasLifetimeLite, isSalePlanTier } from "@/lib/plan"
import {
  branchSlotsSchema,
  clearAddonCancellationSchema,
  extraSeatsSchema,
  extraVinQuotaSchema,
  ocrExtraScansSchema,
  workshopAddonsSchema,
} from "@/lib/validations/workshop-addons"
import { activateBillingOrder } from "@/lib/billing/activate"
import { activateVerifiedWorkshop } from "@/lib/billing/verify-activation"
import { verifiedRegistrationTrialData } from "@/lib/billing/registration-trial"
import type { DemoRequestStatus, SupportRequestStatus, UserRole } from "@prisma/client"
import { workshopApprovedEmail, workshopRejectedEmail } from "@/lib/emails/system-emails"
import { sendSystemEmail } from "@/lib/emails/send-system-email"
import { issuePasswordReset } from "@/lib/password-reset-delivery"
import {
  RESET_RESEND_COOLDOWN_MS,
  formatCooldownWait,
  resendCooldownRemainingMs,
} from "@/lib/password-reset"
import { canReceivePasswordReset } from "@/lib/user-identity"
import { ASSIGNABLE_ROLES, ROLE_LABELS, roleRequiresEmail } from "@/lib/roles"
import { defaultTeamIdForRole } from "@/lib/workshop-teams"
import { ACQUISITION_SOURCES, normalizeAcquisitionAdvisorId } from "@/lib/acquisition-sources"
import type { AcquisitionSource } from "@prisma/client"
import { approveBranchInheritingPlanTx, syncBranchPlanIfAccountTx } from "@/lib/billing/branch-plan-sync"
import { lockAccountOfWorkshopTx, lockAccountThenBranchesTx } from "@/lib/billing/account-lock"
import { clampPaidBranchSlots, currentPaidBranchSlots } from "@/lib/billing/branch-slots"
import { parseAddonCancellations } from "@/lib/billing/addon-cancellation"
import { addonCancellationsColumn } from "@/lib/billing/apply-addon-cancellations"
import { releaseExpiredAddonOrders } from "@/lib/billing/release-expired-addon-orders"
import { pruneBranchSlotCancellation } from "@/lib/billing/admin-addon-cancellations"
import { pickAccountWorkshopId } from "@/lib/billing/account-pick"
import { applyAdminAddonsTx } from "@/lib/admin/apply-addons"
import { clearAddonCancellationTx } from "@/lib/admin/clear-addon-cancellation"
import {
  CANCELLATION_NOTICE_REASONS,
  notifyAddonCancellationCleared,
  type CancellationNoticeResult,
} from "@/lib/admin/addon-cancellation-notice"
import { resolveBillingAccount } from "@/lib/billing/account"
import { activeOcrExtraScans } from "@/lib/ocr/fair-use-shared"
import { istanbulDayKey, istanbulMonthStart } from "@/lib/istanbul-time"
import { SeatLimitError } from "@/lib/rbac"
import { syncMembershipActive, syncMembershipRole } from "@/lib/membership"
import {
  guardMemberActiveChangeTx,
  MemberTargetMissingError,
  LastActiveOwnerError,
  guardMemberRoleChangeTx,
  writeMemberTx,
  syncTechnicianActiveTx,
  syncTechnicianRoleTx,
} from "@/lib/member-mutations"
import { addMemberEmailSchema } from "@/lib/validations/member-email"
import {
  evaluateAdminAddMemberEmail,
  evaluateAdminChangeMemberEmail,
  evaluateAdminRemoveMemberEmail,
} from "@/lib/admin/member-email"
import { isPlatformAdminAddress } from "@/lib/admin/platform-admin-address"
import { changeAdminMemberEmail, writeAdminMemberEmail } from "@/lib/admin/member-email-write"
import {
  notifyOwnersMemberEmailAdded,
  notifyOwnersMemberEmailChanged,
  notifyOwnersMemberEmailRemoved,
  type MemberEmailNoticeResult,
} from "@/lib/admin/member-email-notice"
import { removeMemberEmail } from "@/lib/member-email-removal"
import { sendMemberEmailChangeNotice } from "@/lib/member-email-change-notice"
import { isInviteExpired } from "@/lib/invite"

type Result = { ok: true } | { ok: false; error: string }

export async function updateWorkshopAcquisition(
  workshopId: string,
  input: { acquisitionSource: string; acquisitionAdvisorId?: string },
): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!ACQUISITION_SOURCES.includes(input.acquisitionSource as AcquisitionSource)) return { ok: false, error: "Geçersiz edinim kaynağı." }
  const acquisitionAdvisorId = normalizeAcquisitionAdvisorId(input.acquisitionAdvisorId)
  if (input.acquisitionSource === "sales_advisor" && !acquisitionAdvisorId) return { ok: false, error: "Satış temsilcisi seçimi zorunludur." }
  if (acquisitionAdvisorId) {
    const advisor = await prisma.salesAdvisor.findFirst({ where: { id: acquisitionAdvisorId, disabledAt: null }, select: { id: true } })
    if (!advisor) return { ok: false, error: "Etkin satış temsilcisi bulunamadı." }
  }
  const before = await prisma.workshop.findUnique({ where: { id: workshopId }, select: { acquisitionSource: true, acquisitionAdvisorId: true } })
  if (!before) return { ok: false, error: "İş yeri bulunamadı." }
  await prisma.workshop.update({ where: { id: workshopId }, data: { acquisitionSource: input.acquisitionSource as AcquisitionSource, acquisitionAdvisorId } })
  await AuditLogAction(workshopId, ctx.user.id, "Workshop", workshopId, "workshop_acquisition_updated", JSON.stringify({ before, after: { ...input, acquisitionAdvisorId } }))
  revalidatePath(`/admin/workshops/${workshopId}`, "page")
  revalidatePath("/admin/workshops", "page")
  return { ok: true }
}

/** İş yeri sahibine onay/red bildirimi gönderir. Best-effort — hata aksiyonu bozmaz.
 *  Alıcı: owner User'ın e-postası (yoksa workshop.email fallback). Tenant izolasyonu:
 *  sorgu workshopId ile sınırlı. */
async function sendOwnerDecisionEmail(
  workshopId: string,
  workshopName: string,
  fallbackEmail: string | null,
  decision: "approved" | "rejected",
): Promise<void> {
  try {
    const owner = await prisma.user.findFirst({
      where: { workshopId, role: "owner" },
      select: { email: true, firstName: true },
      orderBy: { createdAt: "asc" },
    })
    const to = owner?.email || fallbackEmail
    if (!to) return

    const built =
      decision === "approved"
        ? workshopApprovedEmail({ firstName: owner?.firstName || "", workshopName })
        : workshopRejectedEmail({ firstName: owner?.firstName || "", workshopName })

    await sendSystemEmail({
      to,
      subject: built.subject,
      html: built.html,
      workshopId,
      templateKey: decision === "approved" ? "workshop_approved" : "workshop_rejected",
      audience: "workshop",
    })
  } catch (err) {
    console.error("[admin] decision email failed:", err instanceof Error ? err.message : err)
  }
}


const DEMO_STATUSES: DemoRequestStatus[] = ["new", "contacted", "qualified", "converted", "archived"]
const SUPPORT_STATUSES: SupportRequestStatus[] = ["new", "in_progress", "resolved", "archived"]

/** Approve a workshop and (re)start its 7-business-day trial. Legacy / manual escape
 *  hatch: self sign-ups now flip to approved automatically when card
 *  verification succeeds (activateVerifiedWorkshop), so this is only reached to
 *  approve a `pending` row without a card (manual admin override) or to
 *  un-reject a previously rejected workshop. */
export async function approveWorkshop(workshopId: string): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId) return { ok: false, error: "İş yeri seçilmedi." }

  const now = new Date()
  const currentPlan = await prisma.workshop.findUnique({ where: { id: workshopId } })
  // #782: hiç doğrulanmamış (pending) kayıt, eski Lite hakkı işaretli olsa bile
  // Servis Paketi denemesiyle açılır; askıdan geri alınan etkin eski Lite
  // atölyesi ise süresiz hakkını korur.
  const pendingRegistration = currentPlan?.approvalStatus === "pending"
  const lifetimeLite = currentPlan && !pendingRegistration ? hasLifetimeLite(currentPlan) : false
  const ws = await prisma.$transaction(async (tx) => {
    // #1050: şube onayı yalnız approvalStatus'u değiştirir; paket hesaptan devralınır.
    const accountId = await lockAccountOfWorkshopTx(tx, workshopId)
    if (accountId !== workshopId) {
      await approveBranchInheritingPlanTx(tx, workshopId, accountId)
      return tx.workshop.findUniqueOrThrow({ where: { id: workshopId } })
    }
    const updated = await tx.workshop.update({
      where: { id: workshopId },
      data: pendingRegistration
        ? verifiedRegistrationTrialData(now)
        : {
            approvalStatus: "approved",
            subscriptionStatus: lifetimeLite ? "active" : "trialing",
            trialStartedAt: lifetimeLite ? null : now,
            trialEndsAt: lifetimeLite ? null : computeTrialEnd(now),
          },
    })
    // #1050: hesap atölyesinin dönemi şubelere yazılır.
    await syncBranchPlanIfAccountTx(tx, workshopId)
    return updated
  })
  await AuditLogAction(workshopId, ctx.user.id, "Workshop", workshopId, "admin_workshop_approved")
  if (!lifetimeLite) await sendOwnerDecisionEmail(workshopId, ws.name, ws.email, "approved")
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/** Reject a workshop (blocks sign-in). */
export async function rejectWorkshop(workshopId: string): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId) return { ok: false, error: "İş yeri seçilmedi." }

  const ws = await prisma.workshop.update({
    where: { id: workshopId },
    data: { approvalStatus: "rejected" },
  })
  await AuditLogAction(workshopId, ctx.user.id, "Workshop", workshopId, "admin_workshop_rejected")
  await sendOwnerDecisionEmail(workshopId, ws.name, ws.email, "rejected")
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/** Activate a paid plan (fulfils any pending upgrade request). Elle
 *  etkinleştirme yalnız satıştaki pakete yapılır (#830); eski `starter` /
 *  `premium` satırı buradan yeniden verilemez, ek özellikler `addons`'la açılır. */
export async function activateWorkshopPlan(
  workshopId: string,
  tier: string,
  input: unknown,
): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId) return { ok: false, error: "İş yeri seçilmedi." }
  if (!isSalePlanTier(tier)) return { ok: false, error: "Geçersiz paket." }
  const parsed = manualPlanActivationSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz dönem." }

  const current = await prisma.workshop.findUnique({
    where: { id: workshopId },
    select: { currentPeriodEnd: true, subscriptionStatus: true, planTier: true, liteFreeGrantedAt: true },
  })
  if (!current) return { ok: false, error: "İş yeri bulunamadı." }
  // A confirmed paid period is a commercial commitment: changing or downgrading
  // it midway must go through the renewal/billing flow, not this manual tool.
  if (current.subscriptionStatus === "active" && current.currentPeriodEnd && current.currentPeriodEnd > new Date()) {
    return { ok: false, error: "Aktif ücretli abonelik dönem ortasında değiştirilemez. Yenileme/faturalandırma akışını kullanın." }
  }

  // Dönem ya da açık "süresiz" seçimi yazılır (#1040); sessiz süresiz erişim yok.
  const period = resolveManualActivationPeriod(parsed.data, new Date())

  const blockedBy = await prisma.$transaction(async (tx) => {
    const self = await tx.workshop.findUnique({ where: { id: workshopId }, select: { organizationId: true } })
    const rows = self?.organizationId
      ? await tx.workshop.findMany({
          where: { organizationId: self.organizationId, kind: "customer" },
          select: { id: true, createdAt: true },
        })
      : []
    // #1050: paket ve dönem hesap atölyesine aittir; şubeler devralır.
    const accountId = rows.length > 0 ? pickAccountWorkshopId(rows) : workshopId
    if (accountId !== workshopId) {
      const account = await tx.workshop.findUnique({ where: { id: accountId }, select: { name: true } })
      return account?.name ?? "ana şube"
    }
    await lockAccountThenBranchesTx(tx, workshopId)
    await tx.workshop.update({
      where: { id: workshopId },
      data: {
        planTier: tier,
        subscriptionStatus: "active",
        billingCycle: period.billingCycle,
        currentPeriodEnd: period.currentPeriodEnd,
        approvalStatus: "approved",
        requestedPlanTier: null,
        planRequestedAt: null,
      },
    })
    await syncBranchPlanIfAccountTx(tx, workshopId)
    return null
  })
  if (blockedBy) return { ok: false, error: `Paket hesap atölyesinden etkinleştirilir: ${blockedBy}` }
  await AuditLogAction(
    workshopId,
    ctx.user.id,
    "Workshop",
    workshopId,
    "admin_plan_activated",
    JSON.stringify(planActivationAuditMetadata(current, tier, "active", period))
  )
  revalidatePath("/admin", "layout")
  return { ok: true }
}

export async function deleteEmptyWorkshop(workshopId: string, confirmationName: string): Promise<Result> {
  await requireAdminCapability("manageWorkshops")
  const workshop = await prisma.workshop.findUnique({ where: { id: workshopId }, select: { name: true } })
  if (!workshop) return { ok: false, error: "İş yeri bulunamadı." }
  if (confirmationName.trim() !== workshop.name) return { ok: false, error: "Silmek için iş yeri adını eksiksiz yazın." }
  const [customers, vehicles, orders, appointments, billingOrders, payments, support] = await Promise.all([
    prisma.customer.count({ where: { workshopId } }), prisma.vehicle.count({ where: { workshopId } }),
    prisma.serviceOrder.count({ where: { workshopId } }), prisma.appointment.count({ where: { workshopId } }),
    prisma.billingOrder.count({ where: { workshopId } }), prisma.paymentTransaction.count({ where: { workshopId } }),
    prisma.supportRequest.count({ where: { workshopId } }),
  ])
  if (customers + vehicles + orders + appointments + billingOrders + payments + support > 0) {
    return { ok: false, error: "Operasyonel, finansal veya destek geçmişi olan iş yeri silinemez." }
  }
  await prisma.$transaction(async (tx) => {
    await tx.auditLog.deleteMany({ where: { workshopId } })
    await tx.communicationLog.deleteMany({ where: { workshopId } })
    // OCR/cron logs are technical bootstrap history, not an operational
    // dependency. They still carry a required workshop FK and must disappear
    // in the same transaction as the audit/communication history.
    await tx.ocrLog.deleteMany({ where: { workshopId } })
    // Ruhsat okutulduğunda araç henüz oluşturulmadan da erişim izi kalabilir.
    // Bu iz, araç geçmişi olmadığı doğrulanmış boş iş yeriyle birlikte silinir.
    await tx.vehicleHistoryGrant.deleteMany({ where: { workshopId } })
    await tx.calendarSyncLog.deleteMany({ where: { workshopId } })
    await tx.reminderExecutionLog.deleteMany({ where: { workshopId } })
    await tx.communicationTemplate.deleteMany({ where: { workshopId } })
    await tx.invite.deleteMany({ where: { workshopId } })
    await tx.pushSubscription.deleteMany({ where: { workshopId } })
    await tx.workshopSettings.deleteMany({ where: { workshopId } })
    // İlk kullanıcılar teknik olarak bir Technician kaydına bağlanmış olabilir.
    // İş emri olan atölyeler zaten yukarıdaki koruma tarafından reddedilir;
    // burada yalnız boş başlangıç ekip kaydını temizliyoruz.
    await tx.user.deleteMany({ where: { workshopId } })
    await tx.technician.deleteMany({ where: { workshopId } })
    await tx.workshop.delete({ where: { id: workshopId } })
  })
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/** Grant/adjust founder-provided extra login seats (paid overage / custom deal). */
export async function setWorkshopExtraSeats(workshopId: string, extraSeats: number): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId) return { ok: false, error: "İş yeri seçilmedi." }
  const parsedSeats = extraSeatsSchema.safeParse(extraSeats)
  if (!parsedSeats.success) return { ok: false, error: "Geçersiz ek koltuk sayısı." }

  // Yalnız koltuk yazılır; paket/durum bu action'da değişmez (#939).
  await prisma.workshop.update({ where: { id: workshopId }, data: { extraSeats: parsedSeats.data } })
  await AuditLogAction(
    workshopId,
    ctx.user.id,
    "Workshop",
    workshopId,
    "admin_extra_seats_set",
    JSON.stringify({ extraSeats: parsedSeats.data })
  )
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/**
 * Hesabın ek şube hakkını (`Workshop.extraBranchSlots`) ayarla (#1050). Yalnız hesap
 * atölyesi satırına yazılır; şube hedeflenirse hesap atölyesine çözülür. Kullanımın
 * altına inmek serbesttir (mevcut şubeler çalışır, yalnız yeni şube engellenir);
 * ücretli kısım yeni limite indirilir.
 */
export async function setWorkshopBranchSlots(workshopId: string, slots: unknown): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId) return { ok: false, error: "İş yeri seçilmedi." }
  const parsed = branchSlotsSchema.safeParse(slots)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz şube hakkı." }

  const result = await prisma.$transaction(async (tx) => {
    const self = await tx.workshop.findFirst({
      where: { id: workshopId, kind: "customer" },
      select: { id: true, organizationId: true },
    })
    if (!self) return null
    const rows = self.organizationId
      ? await tx.workshop.findMany({
          where: { organizationId: self.organizationId, kind: "customer" },
          select: { id: true, createdAt: true, closedAt: true },
        })
      : []
    const accountId = rows.length > 0 ? pickAccountWorkshopId(rows) : self.id
    await lockAccountThenBranchesTx(tx, accountId)
    const account = await tx.workshop.findUnique({
      where: { id: accountId },
      select: { extraBranchSlots: true, paidBranchSlots: true, addons: true, addonCancellations: true },
    })
    if (!account) return null
    const paidBranchSlots = clampPaidBranchSlots(account.paidBranchSlots, parsed.data)
    // #1174: bekleyen ek şube iptali yeni ücretli hakkı aşamaz; hak 0'a indiyse girdi silinir.
    const prune = pruneBranchSlotCancellation(
      parseAddonCancellations(account.addonCancellations),
      currentPaidBranchSlots({ addons: account.addons, paidBranchSlots, extraBranchSlots: parsed.data }),
    )
    if (account.extraBranchSlots === parsed.data && paidBranchSlots === account.paidBranchSlots && !prune.changed) {
      return { accountId }
    }
    await tx.workshop.update({
      where: { id: accountId },
      data: {
        extraBranchSlots: parsed.data,
        paidBranchSlots,
        ...(prune.changed ? { addonCancellations: addonCancellationsColumn(prune.kept) } : {}),
      },
    })
    await tx.auditLog.create({
      data: {
        workshopId: accountId,
        actorUserId: ctx.user.id,
        entityType: "Workshop",
        entityId: accountId,
        action: "admin_branch_slots_set",
        metadataJson: JSON.stringify({
          before: account.extraBranchSlots,
          after: parsed.data,
          paidBranchSlotsRemoved: account.paidBranchSlots - paidBranchSlots,
          used: Math.max(0, rows.filter((r) => r.closedAt == null).length - 1),
          ...(prune.branchSlot ? { branchSlotCancellation: prune.branchSlot } : {}),
        }),
      },
    })
    return { accountId }
  })
  if (!result) return { ok: false, error: "İş yeri bulunamadı." }
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/**
 * Atölyenin ek özelliklerini (add-on) tek tek aç/kapa (#827). Tam liste gönderilir;
 * gelmeyen anahtar kapanır. Paket (`planTier`) ve self-serve yenileme bu alana
 * dokunmaz — `Workshop.addons`'ın yazım yolları bu eylem ve CLI'dır
 * (`scripts/workshop-admin.ts`).
 *
 * Ek özellikler hesap başınadır (#829): değişiklik organizasyonun tüm müşteri
 * şubelerine yayılır; her şube için ayrı denetim kaydı, updateMany ile aynı
 * transaction'da yazılır. Hiçbir hedef değişmiyorsa no-op; aynı listeyi yeniden
 * kaydetmek ayrışmış şubeleri onarır.
 */
export async function setWorkshopAddons(workshopId: string, addons: unknown): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId) return { ok: false, error: "İş yeri seçilmedi." }
  const parsed = workshopAddonsSchema.safeParse(addons)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz ek özellik." }

  // Kilit + okuma + yazım tek interaktif transaction'da (aktivasyonla aynı kilit sırası).
  const result = await prisma.$transaction((tx) =>
    applyAdminAddonsTx(tx, { workshopId, next: parsed.data, actorUserId: ctx.user.id }),
  )
  if (result.status === "not_found") return { ok: false, error: "İş yeri bulunamadı." }
  if (result.status === "noop") return { ok: true }
  const { workshopIds } = result.plan
  for (const id of workshopIds) revalidatePath(`/admin/workshops/${id}`, "page")
  return { ok: true }
}

/**
 * Atölyenin aylık ek katalog kotasını (`Workshop.extraVinQuota`) ayarla (#827).
 * Taban kotanın üzerine eklenir; bağımsız ek kota satışı açılana kadar tek
 * yazım yolu budur.
 */
export async function setWorkshopExtraVinQuota(workshopId: string, extraVinQuota: unknown): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId) return { ok: false, error: "İş yeri seçilmedi." }
  const parsed = extraVinQuotaSchema.safeParse(extraVinQuota)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz ek kota." }

  const workshop = await prisma.workshop.findFirst({
    where: { id: workshopId, kind: "customer" },
    select: { extraVinQuota: true },
  })
  if (!workshop) return { ok: false, error: "İş yeri bulunamadı." }
  if (workshop.extraVinQuota === parsed.data) return { ok: true }

  await prisma.workshop.update({ where: { id: workshopId }, data: { extraVinQuota: parsed.data } })
  await AuditLogAction(
    workshopId,
    ctx.user.id,
    "Workshop",
    workshopId,
    "admin_extra_vin_quota_set",
    JSON.stringify({ before: workshop.extraVinQuota, after: parsed.data }),
  )
  revalidatePath(`/admin/workshops/${workshopId}`, "page")
  return { ok: true }
}

/**
 * Hesabın bu ayki ek ruhsat okuma hakkını (`Workshop.ocrExtraScans`, #1113) ayarla.
 * Değer MUTLAKTIR (eklenmez): içinde bulunulan İstanbul ayı için adil kullanım
 * sınırının üzerine eklenen miktar; 0 = ek hak yok (ay da silinir). Yalnız hesap
 * atölyesi satırına yazılır; şube hedeflenirse hesap atölyesine çözülür. Hak ay
 * dönünce okuma anında düşer (cron yok).
 */
export async function setWorkshopOcrExtraScans(workshopId: string, extraScans: unknown): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId) return { ok: false, error: "İş yeri seçilmedi." }
  const parsed = ocrExtraScansSchema.safeParse(extraScans)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz ek tarama hakkı." }

  const now = new Date()
  const monthStart = istanbulMonthStart(now)
  const result = await prisma.$transaction(async (tx) => {
    const self = await tx.workshop.findFirst({
      where: { id: workshopId, kind: "customer" },
      select: { id: true, organizationId: true },
    })
    if (!self) return null
    const { accountWorkshopId } = await resolveBillingAccount(self, tx)
    await lockAccountThenBranchesTx(tx, accountWorkshopId)
    const account = await tx.workshop.findUnique({
      where: { id: accountWorkshopId },
      select: { ocrExtraScans: true, ocrExtraScansMonth: true },
    })
    if (!account) return null
    const before = activeOcrExtraScans(account, now)
    const after = parsed.data
    if (before === after) return { accountWorkshopId }
    await tx.workshop.update({
      where: { id: accountWorkshopId },
      data: { ocrExtraScans: after, ocrExtraScansMonth: after > 0 ? monthStart : null },
    })
    await tx.auditLog.create({
      data: {
        workshopId: accountWorkshopId,
        actorUserId: ctx.user.id,
        entityType: "Workshop",
        entityId: accountWorkshopId,
        action: "admin_ocr_extra_scans_set",
        metadataJson: JSON.stringify({
          before,
          after,
          month: istanbulDayKey(monthStart).slice(0, 7),
          baseLimit: ADDON_OCR_FAIR_USE_LIMIT,
          effectiveLimit: ADDON_OCR_FAIR_USE_LIMIT + after,
          targetWorkshopId: workshopId,
        }),
      },
    })
    return { accountWorkshopId }
  })
  if (!result) return { ok: false, error: "İş yeri bulunamadı." }
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/**
 * Hesabın bekleyen bir dönem sonu iptalini (`Workshop.addonCancellations`) kaldır
 * (#1174). Şube hedeflenirse hesap atölyesine çözülür; liste yalnız hesap
 * satırında yaşar. Vadesi geçmiş ya da dönemi uzamış girdi de kaldırılabilir —
 * o zaman özellik/hak yeni dönemde bedelsiz açık kalır; arayüz bunu açıkça uyarır,
 * denetim kaydı `due`/`periodExtended` ile taşır. Bekleyen bir ödeme varken
 * kaldırılamaz: sipariş, iptali bilerek fiyatlanmıştır.
 */
export async function clearWorkshopAddonCancellation(
  workshopId: string,
  input: unknown,
): Promise<Result | { ok: true; notified: boolean; notifyReason?: string }> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId) return { ok: false, error: "İş yeri seçilmedi." }
  const parsed = clearAddonCancellationSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz ek özellik." }
  const key = parsed.data

  const now = new Date()
  // Süresi dolmuş ek özellik siparişi bekleyen ödeme sayılmasın (tenant action'larıyla aynı, #1052).
  // Kapsam aşağıdaki bekleyen sipariş sayımıyla aynıdır: hesabın tüm atölyeleri.
  const head = await prisma.workshop.findFirst({
    where: { id: workshopId, kind: "customer" },
    select: { id: true, organizationId: true },
  })
  if (!head) return { ok: false, error: "İş yeri bulunamadı." }
  await releaseExpiredAddonOrders({ workshopId: { in: (await resolveBillingAccount(head)).workshopIds } }, now)

  const result = await prisma.$transaction((tx) =>
    clearAddonCancellationTx(tx, { workshopId, key, actorUserId: ctx.user.id, source: "admin", now }),
  )
  if (!result.ok) return result
  revalidatePath(`/admin/workshops/${result.accountWorkshopId}`, "page")
  if (result.accountWorkshopId !== workshopId) revalidatePath(`/admin/workshops/${workshopId}`, "page")
  // Geçersiz (moot) satır temizliği kiracıyı ilgilendirmez; geçerli iptalin kaldırılması bildirilir (#1194).
  // İşlem kaydedildikten SONRA, en-iyi-çaba: gönderim hatası eylemi bozmaz.
  if (result.row.state === "moot") return { ok: true, notified: false }
  const notice = await notifyAddonCancellationCleared(prisma, {
    accountWorkshopId: result.accountWorkshopId,
    row: result.row,
  }).catch((): CancellationNoticeResult => ({ notified: false, reason: "send_failed" }))
  return notice.notified
    ? { ok: true, notified: true }
    : { ok: true, notified: false, notifyReason: CANCELLATION_NOTICE_REASONS[notice.reason] }
}

/** Update the workflow status of a public demo request lead.
 *  No AuditLog — DemoRequest is not workshop-scoped; its `status`/`updatedAt`
 *  fields already track changes. AuditLog is workshop-bound and inappropriate
 *  for public leads. */
export async function updateDemoRequestStatus(
  requestId: string,
  status: string
): Promise<Result> {
  await requireAdminCapability("manageLeads")
  if (!requestId) return { ok: false, error: "Talep seçilmedi." }
  if (!DEMO_STATUSES.includes(status as DemoRequestStatus)) {
    return { ok: false, error: "Geçersiz durum." }
  }

  await prisma.demoRequest.update({
    where: { id: requestId },
    data: { status: status as DemoRequestStatus },
  })
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/** İç notun konsolda okunabilir kalması için üst sınır; sınırsız metin
 *  denetim kaydını ve liste sorgusunu şişirir. */
const INTERNAL_NOTE_MAX = 2000

/** Destek talebi denetim kaydı — YALNIZ kiracıya bağlı talepler için.
 *  `AuditLog.workshopId` zorunlu olduğundan bağsız bir talebin düşecek yeri yok;
 *  bağlandığı anda sonraki her işlem kiracının denetim kaydında görünür. */
async function logSupportRequest(
  workshopId: string | null,
  actorUserId: string,
  requestId: string,
  action: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  if (!workshopId) return
  await AuditLogAction(
    workshopId,
    actorUserId,
    "SupportRequest",
    requestId,
    action,
    metadata ? JSON.stringify(metadata) : undefined
  )
}

/** Update the workflow status of a public support request.
 *  Kiracıya bağlıysa AuditLog'a düşer (BAK-98); bağsız talepte `status`/`updatedAt`
 *  tek iz olarak kalır. */
export async function updateSupportRequestStatus(
  requestId: string,
  status: string
): Promise<Result> {
  const ctx = await requireAdminCapability("manageLeads")
  if (!requestId) return { ok: false, error: "Talep seçilmedi." }
  if (!SUPPORT_STATUSES.includes(status as SupportRequestStatus)) {
    return { ok: false, error: "Geçersiz durum." }
  }

  const updated = await prisma.supportRequest.update({
    where: { id: requestId },
    data: { status: status as SupportRequestStatus },
    select: { workshopId: true },
  })
  await logSupportRequest(updated.workshopId, ctx.user.id, requestId, "admin_support_request_status", {
    status,
  })
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/** Şikayeti bir iş yerine bağla ya da bağı kaldır (boş `workshopId`).
 *  Denetim kaydı bağın DURDUĞU tarafa yazılır: bağlarken yeni kiracıya,
 *  bağı kaldırırken eski kiracıya — aksi hâlde işlem hiçbir yerde görünmezdi. */
export async function setSupportRequestWorkshop(
  requestId: string,
  workshopId: string
): Promise<Result> {
  const ctx = await requireAdminCapability("manageLeads")
  if (!requestId) return { ok: false, error: "Talep seçilmedi." }

  const nextWorkshopId = workshopId.trim() || null
  if (nextWorkshopId) {
    const exists = await prisma.workshop.findUnique({
      where: { id: nextWorkshopId },
      select: { id: true },
    })
    if (!exists) return { ok: false, error: "İş yeri bulunamadı." }
  }

  const current = await prisma.supportRequest.findUnique({
    where: { id: requestId },
    select: { workshopId: true },
  })
  if (!current) return { ok: false, error: "Talep bulunamadı." }

  await prisma.supportRequest.update({
    where: { id: requestId },
    data: { workshopId: nextWorkshopId },
  })
  await logSupportRequest(
    nextWorkshopId ?? current.workshopId,
    ctx.user.id,
    requestId,
    "admin_support_request_linked",
    { workshopId: nextWorkshopId }
  )
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/** Talebi bir platform yöneticisine ata ya da atamayı kaldır (boş `userId`).
 *  Yalnız ETKİN yönetici atanabilir — pasif bir hesaba atanan talep sahipsiz
 *  kalırdı. */
export async function assignSupportRequest(requestId: string, userId: string): Promise<Result> {
  const ctx = await requireAdminCapability("manageLeads")
  if (!requestId) return { ok: false, error: "Talep seçilmedi." }

  const nextUserId = userId.trim() || null
  if (nextUserId) {
    const admin = await prisma.platformAdmin.findUnique({
      where: { userId: nextUserId },
      select: { disabledAt: true },
    })
    if (!admin || admin.disabledAt) {
      return { ok: false, error: "Yalnız etkin yöneticilere atama yapılabilir." }
    }
  }

  const updated = await prisma.supportRequest.update({
    where: { id: requestId },
    data: { assignedToUserId: nextUserId },
    select: { workshopId: true },
  })
  await logSupportRequest(
    updated.workshopId,
    ctx.user.id,
    requestId,
    "admin_support_request_assigned",
    { assignedToUserId: nextUserId }
  )
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/** Konsol içi not. Metnin kendisi denetim kaydına YAZILMAZ — not serbest metin
 *  ve kişisel veri taşıyabilir; kaydın amacı "kim ne zaman düzenledi". */
export async function saveSupportRequestInternalNote(
  requestId: string,
  note: string
): Promise<Result> {
  const ctx = await requireAdminCapability("manageLeads")
  if (!requestId) return { ok: false, error: "Talep seçilmedi." }
  if (note.length > INTERNAL_NOTE_MAX) {
    return { ok: false, error: `Not en fazla ${INTERNAL_NOTE_MAX} karakter olabilir.` }
  }

  const trimmed = note.trim()
  const updated = await prisma.supportRequest.update({
    where: { id: requestId },
    data: { internalNote: trimmed || null },
    select: { workshopId: true },
  })
  await logSupportRequest(updated.workshopId, ctx.user.id, requestId, "admin_support_request_note", {
    cleared: trimmed.length === 0,
  })
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/** Confirm a pending havale: activate the plan + set the paid period. Doubles
 *  as approval for public direct-purchase workshops. Thin wrapper — the
 *  actual claim-guard transaction lives in activateBillingOrder so the TAMI
 *  payment callback can share it. */
export async function confirmBillingOrder(orderId: string): Promise<Result> {
  const ctx = await requireAdminCapability("confirmBilling")
  if (!orderId) return { ok: false, error: "Sipariş seçilmedi." }

  // Sunucu tarafı guard (UI zaten kartlı siparişte butonu gizliyor ama tek
  // başına yeterli değil): kartlı sipariş yalnız otomatik callback ya da
  // takılı-ödeme retry'ı ile aktive olur. Elle confirm, banka çekimi sürerken
  // çifte aktivasyon riskidir.
  const order = await prisma.billingOrder.findUnique({
    where: { id: orderId },
    select: { method: true },
  })
  if (!order) return { ok: false, error: "Sipariş bulunamadı." }
  if (order.method === "card") {
    return {
      ok: false,
      error:
        "Kartlı siparişler otomatik onaylanır; elle onaylanamaz. Takılı ödeme için 'Aktivasyonu Tekrar Dene' kullanın.",
    }
  }

  const result = await activateBillingOrder(orderId, {
    actor: "admin",
    confirmedByEmail: ctx.user.email,
    actorUserId: ctx.user.id,
  })
  if (!result.ok) return result
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/** Recover a card payment stuck at `callback_received` (bank captured the
 *  charge but activation never completed — see sweepStalePaymentArtifacts'
 *  founder alert). Reuses the exact same claim-guard transaction as the
 *  automated callback and the manual havale confirm, so this can never
 *  double-activate an already-confirmed order. */
export async function retryStuckActivation(transactionId: string): Promise<Result> {
  const ctx = await requireAdminCapability("confirmBilling")
  if (!transactionId) return { ok: false, error: "İşlem seçilmedi." }

  const txn = await prisma.paymentTransaction.findUnique({ where: { id: transactionId } })
  if (!txn) return { ok: false, error: "İşlem bulunamadı." }
  if (txn.status !== "callback_received") {
    return { ok: false, error: "Bu işlem kurtarma için uygun durumda değil." }
  }

  // Kart doğrulama denemelerinin (purpose=card_verification) siparişi yoktur —
  // ayrı bir dal: activateVerifiedWorkshop çağırır (claim-guard'lı, replay-safe).
  // Aynı "yalnız callback_received'dan completed'a" disiplinini korur.
  if (txn.purpose === "card_verification") {
    const activation = await activateVerifiedWorkshop(txn.workshopId)
    if (!activation.ok) {
      return { ok: false, error: "Doğrulama aktivasyonu başarısız oldu — tekrar deneyin." }
    }
    const claimed = await prisma.paymentTransaction.updateMany({
      where: { id: transactionId, status: "callback_received" },
      data: { status: "completed", completedAt: new Date() },
    })
    if (claimed.count > 0) {
      await AuditLogAction(
        txn.workshopId,
        ctx.user.id,
        "PaymentTransaction",
        transactionId,
        "payment_activation_retried",
        JSON.stringify({ purpose: "card_verification", result: "activated" })
      )
    }
    revalidatePath("/admin", "layout")
    return { ok: true }
  }

  if (!txn.billingOrderId) {
    return { ok: false, error: "Bu işlem bir siparişe bağlı değil — bu ekrandan kurtarılamıyor." }
  }

  const activation = await activateBillingOrder(txn.billingOrderId, {
    actor: "admin",
    confirmedByEmail: ctx.user.email,
    actorUserId: ctx.user.id,
  })

  if (activation.ok) {
    const claimed = await prisma.paymentTransaction.updateMany({
      where: { id: transactionId, status: "callback_received" },
      data: { status: "completed", completedAt: new Date() },
    })
    if (claimed.count > 0) {
      await AuditLogAction(
        txn.workshopId,
        ctx.user.id,
        "PaymentTransaction",
        transactionId,
        "payment_activation_retried",
        JSON.stringify({ billingOrderId: txn.billingOrderId, result: "activated" })
      )
    }
    revalidatePath("/admin", "layout")
    return { ok: true }
  }

  // "Bu sipariş zaten işlenmiş." → sipariş artık pending_payment DEĞİL. Bu iki
  // ÇOK farklı durumu kapsar; siparişin gerçek durumunu okuyup ayırıyoruz:
  //  - confirmed: başka bir yol (callback yarışı / önceki retry) aktive etmiş;
  //    para çekilmiş, plan açık → txn'i completed yapıp kapatabiliriz.
  //  - cancelled: sipariş iptal edilmiş ama txn hâlâ callback_received (yani
  //    para çekilmiş olabilir!). BUNU başarı sayıp completed'a çekmek, ödemesi
  //    alınıp aktive edilmemiş bir müşteriyi gizler. txn'e DOKUNMA, hatayı
  //    döndür, distinct bir audit satırı bırak (iade portaldan yapılmalı).
  if (activation.error === "Bu sipariş zaten işlenmiş.") {
    const order = await prisma.billingOrder.findUnique({
      where: { id: txn.billingOrderId },
      select: { status: true },
    })
    if (order?.status === "confirmed") {
      const claimed = await prisma.paymentTransaction.updateMany({
        where: { id: transactionId, status: "callback_received" },
        data: { status: "completed", completedAt: new Date() },
      })
      if (claimed.count > 0) {
        await AuditLogAction(
          txn.workshopId,
          ctx.user.id,
          "PaymentTransaction",
          transactionId,
          "payment_activation_retried",
          JSON.stringify({ billingOrderId: txn.billingOrderId, result: "already_confirmed" })
        )
      }
      revalidatePath("/admin", "layout")
      return { ok: true }
    }

    // İptal (veya beklenmedik başka bir durum): txn callback_received'da bırakılır.
    await AuditLogAction(
      txn.workshopId,
      ctx.user.id,
      "PaymentTransaction",
      transactionId,
      "payment_activation_retry_blocked",
      JSON.stringify({ billingOrderId: txn.billingOrderId, result: "order_cancelled", orderStatus: order?.status ?? "unknown" })
    )
    return {
      ok: false,
      error: "Sipariş iptal edilmiş — ödeme çekildiyse TAMI portalından iade gerekir.",
    }
  }

  // Any other failure (order missing, DB error): leave the txn untouched so
  // it stays visible in the stuck-transactions list for another attempt.
  return activation
}

/** Cancel a pending order (e.g. havale never arrived). */
export async function cancelBillingOrder(orderId: string): Promise<Result> {
  const ctx = await requireAdminCapability("confirmBilling")
  if (!orderId) return { ok: false, error: "Sipariş seçilmedi." }
  const order = await prisma.billingOrder.findUnique({ where: { id: orderId }, select: { id: true, status: true, workshopId: true, method: true } })
  if (!order) return { ok: false, error: "Sipariş bulunamadı." }
  if (order.status !== "pending_payment") return { ok: false, error: "Yalnızca bekleyen sipariş iptal edilebilir." }

  // Kartlı siparişte canlı bir ödeme denemesi (initiated / callback_received)
  // varken iptal etme: para çekilmiş olabilir. Önce ödemenin sonuçlanmasını
  // (veya sweep ile expired olmasını) bekle; aksi halde çekilmiş bir ödemeyi
  // iptal edilmiş bir siparişin arkasına saklamış oluruz.
  if (order.method === "card") {
    const liveTxn = await prisma.paymentTransaction.findFirst({
      where: { billingOrderId: orderId, status: { in: ["initiated", "callback_received"] } },
      select: { id: true },
    })
    if (liveTxn) {
      return {
        ok: false,
        error: "Canlı ödeme denemesi olan kartlı sipariş iptal edilemez. Önce ödemenin sonuçlanmasını bekleyin.",
      }
    }
  }

  const cancelled = await prisma.billingOrder.updateMany({
    where: { id: orderId, status: "pending_payment" },
    data: { status: "cancelled" },
  })
  if (cancelled.count === 0) return { ok: false, error: "Yalnızca bekleyen sipariş iptal edilebilir." }
  await AuditLogAction(order.workshopId, ctx.user.id, "BillingOrder", orderId, "billing_order_cancelled")
  revalidatePath("/admin", "layout")
  return { ok: true }
}

/**
 * Destek müdahalesi (BAK-97): kilitli kalmış bir kullanıcıya şifre sıfırlama
 * bağlantısı gönder.
 *
 * Üç sınır bilerek burada duruyor:
 *  1. **Bağlantı konsola DÖNMEZ.** Token'ı yalnız `issuePasswordReset` görür ve
 *     yalnız e-postaya yazar; ele geçirilmiş bir yönetici hesabı bu aksiyonla
 *     herhangi bir kiracı hesabına giremez.
 *  2. **Kiracı izolasyonu.** `userId` istemciden gelir, sorgu onu SUNUCUDA
 *     `workshopId` ile eşler; başka atölyenin kullanıcısı için token üretilemez.
 *  3. **Tekrar gönderim sınırı.** Son token'ın yaşı DB'den okunur. `rateLimit`
 *     BAK-116'dan beri paylaşımlı sayaç kullanıyor ama pencereleri dakikalık ve
 *     satırları süpürülebilir; token yaşı kalıcı kaydın kendisinden okunmalı.
 */
export async function sendUserPasswordReset(workshopId: string, userId: string): Promise<Result> {
  const ctx = await requireAdminCapability("sendPasswordReset")
  if (!workshopId || !userId) return { ok: false, error: "Kullanıcı seçilmedi." }

  const user = await prisma.user.findFirst({
    where: { id: userId, workshopId },
    select: { id: true, email: true, firstName: true, isActive: true, workshopId: true },
  })
  if (!user) return { ok: false, error: "Kullanıcı bu iş yerinde bulunamadı." }

  if (!canReceivePasswordReset(user) || !user.email) {
    return {
      ok: false,
      error: user.isActive
        ? "Bu hesabın e-postası yok. Şifresini iş yeri sahibi Ayarlar → Ekip'ten sıfırlayabilir. Ya da bir kurucu yönetici kullanıcı satırındaki ⋯ menüsünden “E-posta ekle” ile adres ekleyebilir."
        : "Hesap pasif; önce iş yeri sahibi koltuğu yeniden etkinleştirmeli.",
    }
  }

  const lastToken = await prisma.passwordResetToken.findFirst({
    where: { userId: user.id, createdAt: { gte: new Date(Date.now() - RESET_RESEND_COOLDOWN_MS) } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  })
  const waitMs = resendCooldownRemainingMs(lastToken?.createdAt)
  if (waitMs > 0) {
    return {
      ok: false,
      error: `Bu kullanıcıya az önce bir bağlantı gönderildi. ${formatCooldownWait(waitMs)} sonra tekrar deneyin.`,
    }
  }

  const delivery = await issuePasswordReset(
    { id: user.id, email: user.email, firstName: user.firstName, workshopId: user.workshopId },
    { awaitDelivery: true },
  )

  // Denetim kaydı gönderim BAŞARISIZ olsa da yazılır: token üretilmiş ve
  // kullanıcının önceki bağlantıları geçersizlenmiştir — bu bir olaydır.
  await AuditLogAction(
    workshopId,
    ctx.user.id,
    "User",
    user.id,
    "password_reset_sent",
    JSON.stringify({ targetUserId: user.id, targetEmail: user.email, delivered: delivery.ok }),
  )

  if (!delivery.ok) {
    return { ok: false, error: "Bağlantı üretildi ama e-posta gönderilemedi. İletişim kayıtlarına bakın." }
  }

  revalidatePath(`/admin/workshops/${workshopId}`, "page")
  return { ok: true }
}

/** Ortak kapıların tipli iş kuralı hatalarını konsol diliyle sonuca çevirir (konsolda sahip "Yönetici"); diğer her hata yeniden fırlar. */
function memberMutationFailure(e: unknown): Result {
  if (e instanceof LastActiveOwnerError) {
    return {
      ok: false,
      error:
        e.kind === "demote"
          ? "İş yerinin son aktif yöneticisi düşürülemez."
          : "İş yerinin son aktif yöneticisi devre dışı bırakılamaz.",
    }
  }
  if (e instanceof MemberTargetMissingError) return { ok: false, error: "Kullanıcı bu iş yerinde bulunamadı." }
  if (e instanceof SeatLimitError) {
    return { ok: false, error: `İş yerinin koltuk limiti dolu (${e.used}/${e.limit}); önce ek koltuk tanımlayın.` }
  }
  throw e
}

/** Yönetim konsolundaki ekip satırı aksiyonları. Kilit, son aktif yönetici
 * koruması, koltuk sınırı ve Technician eşitlemesi atölye tarafıyla ortaktır
 * (`@/lib/member-mutations`, #1491); e-posta gereksinimleri sunucuda yeniden doğrulanır. */
export async function updateWorkshopUserRole(workshopId: string, userId: string, role: UserRole): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId || !userId || !ASSIGNABLE_ROLES.includes(role)) return { ok: false, error: "Geçersiz kullanıcı veya rol." }
  const user = await prisma.user.findFirst({ where: { id: userId, workshopId }, select: { id: true, role: true, email: true, isActive: true } })
  if (!user) return { ok: false, error: "Kullanıcı bu iş yerinde bulunamadı." }
  if (roleRequiresEmail(role) && !user.email) return { ok: false, error: `${ROLE_LABELS[role]} rolü için e-posta adresi zorunludur. Önce kullanıcı satırındaki ⋯ menüsünden “E-posta ekle” ile adres ekleyin.` }
  let previousRole: UserRole = user.role
  let unchanged = false
  try {
    await prisma.$transaction(async (tx) => {
      // Kilit, son-sahip koruması ve Technician eşitlemesi atölye tarafıyla ortak (#1491).
      const fresh = await guardMemberRoleChangeTx(tx, { workshopId, userId: user.id, newRole: role })
      previousRole = fresh.role
      if (fresh.role === role) {
        // Aynı rolü yeniden kaydetmek kaymış üyeliği onarır (#1443); denetim kaydı yazılmaz.
        unchanged = true
        await syncMembershipRole(tx, { userId: user.id, workshopId, role: fresh.role })
        return
      }
      await dropForeignPendingEmailVerification(tx, user.id)
      // #1489: rol değişince üye yeni rolün varsayılan ekibine taşınır.
      const teamId = await defaultTeamIdForRole(tx, workshopId, role)
      await writeMemberTx(tx, { workshopId, userId: user.id, data: { role, teamId } })
      await syncMembershipRole(tx, { userId: user.id, workshopId, role })
      await syncTechnicianRoleTx(tx, { workshopId, technicianId: fresh.technicianId, userId: user.id, role })
    })
  } catch (e) {
    return memberMutationFailure(e)
  }
  if (unchanged) return { ok: true }
  await AuditLogAction(workshopId, ctx.user.id, "User", user.id, "workshop_user_role_updated", JSON.stringify({ before: previousRole, after: role }))
  revalidatePath(`/admin/workshops/${workshopId}`, "page")
  return { ok: true }
}

export async function setWorkshopUserActive(workshopId: string, userId: string, isActive: boolean): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId || !userId) return { ok: false, error: "Kullanıcı seçilmedi." }
  const user = await prisma.user.findFirst({ where: { id: userId, workshopId }, select: { id: true, role: true, isActive: true } })
  if (!user) return { ok: false, error: "Kullanıcı bu iş yerinde bulunamadı." }
  let unchanged = false
  try {
    await prisma.$transaction(async (tx) => {
      // Kilit, son-sahip koruması, koltuk sınırı ve Technician eşitlemesi atölye tarafıyla ortak (#1491).
      const fresh = await guardMemberActiveChangeTx(tx, { workshopId, userId: user.id, isActive })
      if (fresh.isActive === isActive) {
        // Aynı durumu yeniden kaydetmek kaymış üyeliği onarır (#1443); denetim kaydı yazılmaz.
        unchanged = true
        await syncMembershipActive(tx, { userIds: [user.id], workshopId, isActive: fresh.isActive })
        return
      }
      await dropForeignPendingEmailVerification(tx, user.id)
      await writeMemberTx(tx, { workshopId, userId: user.id, data: { isActive } })
      await syncMembershipActive(tx, { userIds: [user.id], workshopId, isActive })
      await syncTechnicianActiveTx(tx, { workshopId, technicianId: fresh.technicianId, userId: user.id, isActive })
    })
  } catch (e) {
    return memberMutationFailure(e)
  }
  if (unchanged) return { ok: true }
  await AuditLogAction(workshopId, ctx.user.id, "User", user.id, "workshop_user_active_changed", JSON.stringify({ isActive }))
  revalidatePath(`/admin/workshops/${workshopId}`, "page")
  return { ok: true }
}

/**
 * Yönetim konsolundan kullanıcı adıyla açılmış (e-postasız) üyeye e-posta ekle
 * (#1450). Kiracı tarafındaki `addMemberEmailAction` (#1442) ile aynı kurallar:
 * yalnız EKLEME, adres global tekil, bekleyen davetle çakışmaz. Kullanıcı adı ve
 * şifreye dokunulmaz.
 *
 * Güvenlik sınırı (alpkaan kararı, 2026-12-05): yalnız founder
 * (`manageWorkshops`), adres DOĞRULANMADAN doğrudan yazılır. Eklenen adres
 * hesabı şifre sıfırlamaya ve e-posta gerektiren rollere açar; bu yüzden her
 * yazım aynı işlemde `AuditLog`'a düşer (`writeAdminMemberEmail`) ve iş yerinin
 * etkin sahiplerine bilgi e-postası gider (tespit kontrolü). Bildirim sonucu
 * `workshop_user_email_notice` satırına yazılır; bildirim hatası yazımı geri
 * almaz.
 */
export async function addWorkshopUserEmail(workshopId: string, userId: string, email: string): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId || !userId) return { ok: false, error: "Kullanıcı seçilmedi." }
  const parsed = addMemberEmailSchema.safeParse({ email })
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz e-posta" }
  const normalizedEmail = parsed.data.email

  const target = await prisma.user.findFirst({
    where: { id: userId, workshopId },
    select: { id: true, email: true, username: true, firstName: true, lastName: true },
  })
  if (!target) return { ok: false, error: "Kullanıcı bu iş yerinde bulunamadı." }

  const [emailOwner, invite, pendingVerification] = await Promise.all([
    prisma.user.findUnique({ where: { email: normalizedEmail }, select: { workshopId: true } }),
    prisma.invite.findUnique({
      where: { workshopId_email: { workshopId, email: normalizedEmail } },
      select: { status: true, expiresAt: true },
    }),
    // #1447: adres başka bir kullanıcı için doğrulama bekliyorsa (yalnız süresi
    // dolmamış satırlar — kiracı akışıyla aynı) doğrudan yazım onu öldürürdü.
    prisma.memberEmailVerification.findFirst({
      where: { email: normalizedEmail, userId: { not: userId }, expiresAt: { gt: new Date() } },
      select: { id: true },
    }),
  ])
  const reason = evaluateAdminAddMemberEmail({
    workshopId,
    newEmailIsPlatformAdmin: await isPlatformAdminAddress(prisma, normalizedEmail),
    target: { email: target.email },
    emailOwner,
    hasLiveInvite: invite?.status === "pending" && !isInviteExpired(invite.expiresAt),
    hasPendingVerificationForOther: pendingVerification !== null,
  })
  if (reason) return { ok: false, error: reason }

  const written = await writeAdminMemberEmail(prisma, {
    workshopId,
    userId,
    actorUserId: ctx.user.id,
    email: normalizedEmail,
    username: target.username,
  })
  if (!written.ok) return written

  // Sahip bildirimi işlem DIŞINDA, kayıttan sonra: e-posta gönderimi geri
  // alınamaz ve uzun sürebilir. Sonucu ayrı bir denetim satırına düşer —
  // tespit kontrolü sessizce başarısız olmasın.
  await recordOwnerEmailNotice(
    "addWorkshopUserEmail",
    { workshopId, actorUserId: ctx.user.id, userId, kind: "added" },
    () =>
      notifyOwnersMemberEmailAdded(prisma, {
        workshopId,
        targetUserId: userId,
        memberLabel: adminMemberLabel(target),
        email: normalizedEmail,
      }),
  )

  revalidatePath(`/admin/workshops/${workshopId}`, "page")
  return { ok: true }
}

/**
 * Sahip bildirimi sonucunu denetime yazar (#1459). Bildirim en-iyi-çabadır:
 * hata yazımı geri almaz, ama sessiz de kalmaz (log + `workshop_user_email_notice`).
 */
async function recordOwnerEmailNotice(
  tag: string,
  i: { workshopId: string; actorUserId: string; userId: string; kind: "added" | "changed" | "removed" },
  send: () => Promise<MemberEmailNoticeResult>,
): Promise<void> {
  let notice: MemberEmailNoticeResult = { recipients: 0, sent: 0 }
  try {
    notice = await send()
  } catch (e) {
    console.error(`[${tag}] owner notice failed:`, e instanceof Error ? e.message : e)
  }
  if (notice.recipients === 0 || notice.sent < notice.recipients) {
    console.error(`[${tag}] owner notice not fully delivered`, { workshopId: i.workshopId, targetUserId: i.userId, ...notice })
  }
  try {
    await AuditLogAction(
      i.workshopId,
      i.actorUserId,
      "User",
      i.userId,
      "workshop_user_email_notice",
      JSON.stringify({ targetUserId: i.userId, kind: i.kind, recipients: notice.recipients, sent: notice.sent }),
    )
  } catch (e) {
    console.error(`[${tag}] notice audit failed:`, e instanceof Error ? e.message : e)
  }
}

const adminMemberLabel = (t: { firstName: string | null; lastName: string | null; username: string | null }) =>
  [t.firstName, t.lastName].filter(Boolean).join(" ") || t.username || "Kullanıcı"

/**
 * Yönetim konsolundan e-postası OLAN üyenin adresini değiştir (#1459).
 *
 * Güvenlik sınırı (alpkaan kararı, 2026-12-05): yalnız founder
 * (`manageWorkshops`); yeni adres DOĞRULANMADAN doğrudan yazılır — zincir artık
 * e-postası olan hesaplara, sahipler dahil, uzanır. Tespit kontrolleri: aynı
 * işlemde `AuditLog`, eski adrese bildirim ve iş yeri sahiplerine bilgi
 * e-postası. Kullanılmamış şifre sıfırlama bağlantıları ölür, oturumlar sürer.
 * Platform yöneticisi hesabı ve aktörün kendisi reddedilir.
 */
export async function changeWorkshopUserEmail(workshopId: string, userId: string, email: string): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId || !userId) return { ok: false, error: "Kullanıcı seçilmedi." }
  const parsed = addMemberEmailSchema.safeParse({ email })
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz e-posta" }
  const normalizedEmail = parsed.data.email

  const target = await prisma.user.findFirst({
    where: { id: userId, workshopId },
    select: {
      id: true,
      email: true,
      username: true,
      firstName: true,
      lastName: true,
      platformAdmin: { select: { id: true } },
    },
  })
  if (!target) return { ok: false, error: "Kullanıcı bu iş yerinde bulunamadı." }

  const [emailOwner, invite, pendingVerification] = await Promise.all([
    prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true, workshopId: true } }),
    prisma.invite.findUnique({
      where: { workshopId_email: { workshopId, email: normalizedEmail } },
      select: { status: true, expiresAt: true },
    }),
    prisma.memberEmailVerification.findFirst({
      where: { email: normalizedEmail, userId: { not: userId }, expiresAt: { gt: new Date() } },
      select: { id: true },
    }),
  ])
  const reason = evaluateAdminChangeMemberEmail({
    workshopId,
    newEmailIsPlatformAdmin: await isPlatformAdminAddress(prisma, normalizedEmail),
    actorUserId: ctx.user.id,
    target: { id: target.id, email: target.email, isPlatformAdmin: target.platformAdmin !== null },
    newEmail: normalizedEmail,
    emailOwner,
    hasLiveInvite: invite?.status === "pending" && !isInviteExpired(invite.expiresAt),
    hasPendingVerificationForOther: pendingVerification !== null,
  })
  if (reason || !target.email) return { ok: false, error: reason ?? "Kullanıcı bu iş yerinde bulunamadı." }
  const previousEmail = target.email

  const written = await changeAdminMemberEmail(prisma, {
    workshopId,
    userId,
    actorUserId: ctx.user.id,
    previousEmail,
    email: normalizedEmail,
    username: target.username,
    now: new Date(),
  })
  if (!written.ok) return written

  // Bildirimler işlem DIŞINDA, kayıttan sonra (geri alınamaz, uzun sürebilir).
  await sendMemberEmailChangeNotice({
    kind: "changed",
    to: previousEmail,
    workshopId,
    targetUserId: userId,
    actorUserId: ctx.user.id,
    initiatedBy: "support",
  })
  await recordOwnerEmailNotice(
    "changeWorkshopUserEmail",
    { workshopId, actorUserId: ctx.user.id, userId, kind: "changed" },
    () =>
      notifyOwnersMemberEmailChanged(prisma, {
        workshopId,
        targetUserId: userId,
        memberLabel: adminMemberLabel(target),
        previousEmail,
        email: normalizedEmail,
        hasUsername: Boolean(target.username),
      }),
  )

  revalidatePath(`/admin/workshops/${workshopId}`, "page")
  return { ok: true }
}

/**
 * Yönetim konsolundan üyenin e-postasını kaldır (#1459). Aynı founder sınırı ve
 * tespit kontrolleri; kullanıcı adı olmayan ya da e-posta zorunlu rolde olan
 * üyede iki DB CHECK'i yüzünden reddedilir. Şifre sıfırlama bağlantıları ölür.
 */
export async function removeWorkshopUserEmail(workshopId: string, userId: string): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId || !userId) return { ok: false, error: "Kullanıcı seçilmedi." }

  const target = await prisma.user.findFirst({
    where: { id: userId, workshopId },
    select: {
      id: true,
      email: true,
      username: true,
      role: true,
      firstName: true,
      lastName: true,
      platformAdmin: { select: { id: true } },
    },
  })
  if (!target) return { ok: false, error: "Kullanıcı bu iş yerinde bulunamadı." }

  const reason = evaluateAdminRemoveMemberEmail({
    actorUserId: ctx.user.id,
    target: {
      id: target.id,
      email: target.email,
      username: target.username,
      role: target.role,
      isPlatformAdmin: target.platformAdmin !== null,
    },
  })
  if (reason || !target.email) return { ok: false, error: reason ?? "Kullanıcı bu iş yerinde bulunamadı." }
  const previousEmail = target.email

  const removed = await removeMemberEmail(prisma, {
    workshopId,
    userId,
    actorUserId: ctx.user.id,
    email: previousEmail,
    username: target.username,
    now: new Date(),
    auditAction: "workshop_user_email_removed",
  })
  if (!removed.ok) return removed

  await sendMemberEmailChangeNotice({
    kind: "removed",
    to: previousEmail,
    workshopId,
    targetUserId: userId,
    actorUserId: ctx.user.id,
    initiatedBy: "support",
  })
  await recordOwnerEmailNotice(
    "removeWorkshopUserEmail",
    { workshopId, actorUserId: ctx.user.id, userId, kind: "removed" },
    () =>
      notifyOwnersMemberEmailRemoved(prisma, {
        workshopId,
        targetUserId: userId,
        memberLabel: adminMemberLabel(target),
        previousEmail,
      }),
  )

  revalidatePath(`/admin/workshops/${workshopId}`, "page")
  return { ok: true }
}

/** Atölyenin BakımX ürün iskontosunu ayarla (BAK-47). */
export async function updateWorkshopBakimxDiscount(
  workshopId: string,
  discountBps: number,
): Promise<Result> {
  const ctx = await requireAdminCapability("manageWorkshops")
  if (!workshopId) return { ok: false, error: "İş yeri seçilmedi." }
  if (!Number.isInteger(discountBps) || discountBps < 0 || discountBps > 10000) {
    return { ok: false, error: "İskonto 0-10000 bps aralığında olmalıdır." }
  }

  const workshop = await prisma.workshop.findUnique({
    where: { id: workshopId },
    select: { bakimxDiscountBps: true },
  })
  if (!workshop) return { ok: false, error: "İş yeri bulunamadı." }

  const oldValue = workshop.bakimxDiscountBps
  await prisma.workshop.update({
    where: { id: workshopId },
    data: { bakimxDiscountBps: discountBps },
  })

  await AuditLogAction(
    workshopId,
    ctx.user.id,
    "Workshop",
    workshopId,
    "workshop_bakimx_discount_updated",
    JSON.stringify({ beforeBps: oldValue, afterBps: discountBps }),
  )

  revalidatePath(`/admin/workshops/${workshopId}`, "page")
  return { ok: true }
}
