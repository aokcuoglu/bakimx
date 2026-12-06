"use server"

import { gateOkFalse, resolveGate, type GateOkFalse } from "@/lib/action-gate-result"
import { z } from "zod/v4"
import bcrypt from "bcryptjs"
import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import type { UserRole } from "@prisma/client"
import { fail, toErr, type Err } from "./errors"
import { requireFeatureWorkshop, requireWritableFeatureWorkshop, assertWorkshopAccess } from "@/lib/auth"
import { canActOnMember, parsePermissions, type Permission } from "@/lib/roles"
import { assertCanGrantRole, assertCanGrantTeam, defaultTeamIdForRole, resolveRoleDestination } from "@/lib/workshop-teams"
import { UserFacingError } from "@/lib/user-error"
import { prisma } from "@/lib/db"
import { AuditLogAction } from "@/lib/audit"
import {
  assertCanManageTeam,
  assertCanAssignRole,
  assertCanModifyMember,
  assertSeatAvailableTx,
  SeatLimitError,
  ROLE_LABELS,
} from "@/lib/rbac"
import { generateInviteToken, inviteExpiry, buildInviteUrl, isInviteExpired } from "@/lib/invite"
import { getEffectiveSeatLimit, getPlanState } from "@/lib/plan"
import { escapeHtml } from "@/lib/html-escape"
import { rateLimit } from "@/lib/rate-limit"
import { isUniqueConstraintError } from "@/lib/prisma-errors"
import { sendEmailDirect } from "@/lib/communications"
import {
  isValidUsername,
  normalizeUsername,
  roleAllowedForUser,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from "@/lib/user-identity"
import { generateTempPassword } from "@/lib/temp-password"
import { syncMembershipActive, syncMembershipRole } from "@/lib/membership"
import { personnelName, technicianRoleForUser } from "@/lib/personnel"
import {
  guardMemberActiveChangeAsActorTx,
  guardMemberEditAsActorTx,
  guardMemberRoleChangeAsActorTx,
  lockWorkshopTx,
  readActorTx,
  writeMemberTx,
  assertTechnicianLinkableTx,
  syncTechnicianActiveTx,
  syncTechnicianRoleTx,
} from "@/lib/member-mutations"
import { addMemberEmailSchema } from "@/lib/validations/member-email"
import {
  evaluateAddMemberEmail,
  evaluateChangeMemberEmail,
  evaluateRemoveMemberEmail,
  memberEmailConflictMessage,
  MEMBER_EDIT_FORBIDDEN,
  MEMBER_EMAIL_CHANGED_MEANWHILE,
  MEMBER_EMAIL_SELF,
} from "@/lib/member-email-rules"
import { removeMemberEmailTx } from "@/lib/member-email-removal"
import { sendMemberEmailChangeNotice } from "@/lib/member-email-change-notice"
import {
  isMemberEmailVerificationExpired,
  MEMBER_EMAIL_PENDING_VERIFICATION,
  MEMBER_EMAIL_REQUEST_REVOKED,
  MEMBER_EMAIL_VERIFICATION_NOT_FOUND,
} from "@/lib/member-email-verification"
import {
  cancelMemberEmailVerification,
  requestMemberEmailVerification,
  resendMemberEmailVerification,
  type MemberEmailVerificationScope,
} from "@/lib/member-email-verification-service"
import { dropForeignPendingEmailVerification } from "@/lib/member-email-verification-cleanup"
import { formatCooldownWait } from "@/lib/password-reset"

function requireWritableWorkshop(permission: Permission) {
  return requireWritableFeatureWorkshop(permission, "team")
}

function revalidateMembers() {
  revalidatePath("/settings/members-and-teams/members")
  revalidatePath("/settings/members-and-teams/teams")
}

type Ok = { ok: true; inviteUrl?: string; emailDelivered?: boolean }
type Result = Ok | Err | GateOkFalse

/** Geçici şifre YALNIZ bu cevapta görünür; DB'de bcrypt özeti durur, log'a hiç düşmez. */
export type IssuedCredentials = {
  fullName: string
  username: string
  tempPassword: string
}
type CredentialsResult = { ok: true; credentials: IssuedCredentials } | Err | GateOkFalse

const roleSchema = z.enum(["cirak", "usta", "manager", "owner"])
const inviteSchema = z.object({
  email: z.email("Geçerli bir e-posta adresi giriniz"),
  role: roleSchema.default("usta"),
})

/**
 * E-postasız yoldan açılabilen roller. `owner`/`manager` BİLEREK yok: onlarda
 * e-posta zorunludur (BAK-40 kuralı, DB CHECK'i ile de zorlanır) ve e-posta
 * davetiyle gelirler.
 */
const localMemberRoleSchema = z.enum(["usta", "cirak"])

const localMemberSchema = z.object({
  firstName: z.string().trim().min(1, "Ad zorunludur").max(60),
  lastName: z.string().trim().min(1, "Soyad zorunludur").max(60),
  username: z
    .string()
    .trim()
    .min(USERNAME_MIN_LENGTH, `Kullanıcı adı en az ${USERNAME_MIN_LENGTH} karakter olmalıdır`)
    .max(USERNAME_MAX_LENGTH, `Kullanıcı adı en fazla ${USERNAME_MAX_LENGTH} karakter olabilir`),
  role: localMemberRoleSchema,
})

const USERNAME_FORMAT_MESSAGE =
  "Kullanıcı adı yalnız küçük harf, rakam, nokta, tire ve alt tire içerebilir."
const USERNAME_TAKEN_MESSAGE = "Bu kullanıcı adı iş yerinizde zaten kullanılıyor."

/** Prisma benzersizlik ihlali `User.username` üzerinde mi? */
function isUsernameConflict(error: unknown): boolean {
  return isUniqueConstraintError(error, "username")
}

async function requestOrigin(): Promise<string> {
  const h = await headers()
  const host = h.get("host") ?? "localhost:3001"
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")
  return `${proto}://${host}`
}

async function sendInviteEmail(opts: {
  email: string
  role: UserRole
  workshopName: string
  url: string
}) {
  const ws = escapeHtml(opts.workshopName)
  const subject = `${opts.workshopName} ekibine davet edildiniz`
  const html =
    `<p>Merhaba,</p>` +
    `<p><strong>${ws}</strong> sizi BakimX ekibine <strong>${ROLE_LABELS[opts.role]}</strong> olarak davet etti.</p>` +
    `<p><a href="${opts.url}">Daveti kabul edin ve şifrenizi belirleyin</a></p>` +
    `<p>Bu bağlantı 7 gün geçerlidir.</p>`
  const text = `${opts.workshopName} sizi BakimX ekibine davet etti. Kabul etmek için: ${opts.url} (7 gün geçerli)`
  try {
    await sendEmailDirect(opts.email, subject, html, text)
  } catch {
    // Non-fatal: the invite row + returned link still let the owner share it.
  }
}

/** Invite a teammate by e-mail. Owner/manager only. */
export async function inviteMemberAction(formData: FormData): Promise<Result> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)

    const parsed = inviteSchema.safeParse({
      email: String(formData.get("email") ?? "").trim().toLowerCase(),
      role: String(formData.get("role") ?? "staff"),
    })
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Geçersiz bilgiler")
    const { email, role } = parsed.data

    assertCanAssignRole(user.role, role)
    // Davet kabulü anlık görüntüdür: izin kapısı yalnız oluşturmada koşar (#1489).
    await assertCanGrantRole(prisma, user, user.workshopId, role)
    if (user.email && email === user.email.toLowerCase()) return fail("Kendinizi davet edemezsiniz.")

    // Global e-mail uniqueness: an account can belong to only one workshop.
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { workshopId: true },
    })
    if (existing) return fail(memberEmailConflictMessage(existing.workshopId, user.workshopId))
    // #1447: aynı adres bu atölyede bir üye için doğrulama bekliyorsa davet
    // kabul edilince ikinci bir hesap açılır, doğrulama da boşa düşerdi.
    const pendingVerification = await prisma.memberEmailVerification.findFirst({
      where: { email, expiresAt: { gt: new Date() }, user: { workshopId: user.workshopId } },
      select: { id: true },
    })
    if (pendingVerification) return fail(MEMBER_EMAIL_PENDING_VERIFICATION)

    const ws = await prisma.workshop.findUnique({
      where: { id: user.workshopId },
      select: {
        name: true,
        planTier: true,
        extraSeats: true,
        subscriptionStatus: true,
        approvalStatus: true,
        trialEndsAt: true,
      liteFreeGrantedAt: true,
        currentPeriodEnd: true,
      },
    })

    const { token, tokenHash } = generateInviteToken()
    const now = new Date()
    const invite = await prisma.$transaction(async (tx) => {
      // Serialize seat-consuming operations for this workshop (closes the race
      // where two concurrent invites both pass the limit check).
      await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${user.workshopId} FOR UPDATE`
      // Aktörün rolü ve ekip izinleri kilit altında yeniden okunur (#1510).
      const actor = await readActorTx(tx, { workshopId: user.workshopId, actorId: user.id })
      assertCanAssignRole(actor.role, role)
      assertCanManageTeam(actor)
      await assertCanGrantRole(tx, actor, user.workshopId, role)

      // Re-inviting an already-live pending invite reuses its reserved seat.
      const existing = await tx.invite.findUnique({
        where: { workshopId_email: { workshopId: user.workshopId, email } },
        select: { status: true, expiresAt: true },
      })
      const reusesSeat = existing?.status === "pending" && existing.expiresAt > now

      if (!reusesSeat) {
        const activeUsers = await tx.user.count({
          where: { workshopId: user.workshopId, isActive: true },
        })
        const pendingInvites = await tx.invite.count({
          where: { workshopId: user.workshopId, status: "pending", expiresAt: { gt: now } },
        })
        const used = activeUsers + pendingInvites
        const tier = getPlanState(ws!).accessTier
        const limit = getEffectiveSeatLimit(ws!)
        if (used >= limit) {
          throw new SeatLimitError(tier, used, limit)
        }
      }

      return tx.invite.upsert({
        where: { workshopId_email: { workshopId: user.workshopId, email } },
        update: {
          role,
          tokenHash,
          status: "pending",
          expiresAt: inviteExpiry(),
          acceptedAt: null,
          createdByUserId: user.id,
        },
        create: {
          workshopId: user.workshopId,
          email,
          role,
          tokenHash,
          status: "pending",
          expiresAt: inviteExpiry(),
          createdByUserId: user.id,
        },
      })
    })

    await AuditLogAction(
      user.workshopId,
      user.id,
      "Invite",
      invite.id,
      "invite_sent",
      JSON.stringify({ email, role })
    )

    const url = buildInviteUrl(await requestOrigin(), token)
    await sendInviteEmail({ email, role, workshopName: ws?.name ?? "BakimX", url })

    revalidateMembers()
    return { ok: true, inviteUrl: url }
  } catch (e) {
    return toErr(e)
  }
}

const INVITE_NO_LONGER_VALID = "Bu davet artık geçerli değil."

/** Re-issue a pending invite (new token + e-mail). */
export async function resendInviteAction(inviteId: string): Promise<Result> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    const invite = await prisma.invite.findUnique({ where: { id: inviteId } })
    assertWorkshopAccess(invite, user.workshopId, "Davet")
    // Don't let a lower rank re-issue/extend a higher-rank invite (e.g. a manager
    // keeping an owner invite alive).
    assertCanAssignRole(user.role, invite!.role)
    await assertCanGrantRole(prisma, user, user.workshopId, invite!.role)
    if (invite!.status !== "pending") return fail("Bu davet yeniden gönderilemez.")

    const ws = await prisma.workshop.findUnique({
      where: { id: user.workshopId },
      select: { name: true },
    })
    const { token, tokenHash } = generateInviteToken()
    // Fast path on the session; the locked re-read below is authoritative (#1520).
    const reissued = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${user.workshopId} FOR UPDATE`
      const actor = await readActorTx(tx, { workshopId: user.workshopId, actorId: user.id })
      const fresh = await tx.invite.findFirst({
        where: { id: inviteId, workshopId: user.workshopId },
        select: { email: true, role: true, status: true, expiresAt: true },
      })
      if (!fresh || fresh.status !== "pending") return null
      assertCanAssignRole(actor.role, fresh.role)
      assertCanManageTeam(actor)
      await assertCanGrantRole(tx, actor, user.workshopId, fresh.role)
      // An expired invite no longer holds a seat — re-check the limit before
      // bringing it back to life. A still-live pending invite already holds its seat.
      if (isInviteExpired(fresh.expiresAt)) {
        await assertSeatAvailableTx(tx, user.workshopId)
      }
      const { count } = await tx.invite.updateMany({
        where: { id: inviteId, workshopId: user.workshopId, status: "pending" },
        // Yeniden veren, kabulde yetkisi sınanan davetçi olur (#1489).
        data: {
          tokenHash,
          status: "pending",
          expiresAt: inviteExpiry(),
          acceptedAt: null,
          createdByUserId: user.id,
        },
      })
      return count === 1 ? { email: fresh.email, role: fresh.role } : null
    })
    if (!reissued) return fail(INVITE_NO_LONGER_VALID)
    await AuditLogAction(user.workshopId, user.id, "Invite", inviteId, "invite_resent")

    const url = buildInviteUrl(await requestOrigin(), token)
    await sendInviteEmail({ email: reissued.email, role: reissued.role, workshopName: ws?.name ?? "BakimX", url })

    revalidateMembers()
    return { ok: true, inviteUrl: url }
  } catch (e) {
    return toErr(e)
  }
}

/** Revoke a pending invite (its link dies immediately). */
export async function revokeInviteAction(inviteId: string): Promise<Result> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    // Fast path on the session; the locked re-read below is authoritative (#1517).
    assertCanManageTeam(user)
    const invite = await prisma.invite.findUnique({ where: { id: inviteId } })
    assertWorkshopAccess(invite, user.workshopId, "Davet")
    assertCanAssignRole(user.role, invite!.role)
    if (invite!.status !== "pending") return fail(INVITE_NO_LONGER_VALID)

    const revoked = await prisma.$transaction(async (tx) => {
      await lockWorkshopTx(tx, user.workshopId)
      const actor = await readActorTx(tx, { workshopId: user.workshopId, actorId: user.id })
      assertCanManageTeam(actor)
      const fresh = await tx.invite.findFirst({
        where: { id: inviteId, workshopId: user.workshopId },
        select: { role: true, status: true },
      })
      if (!fresh) throw new UserFacingError("Davet bulunamadı")
      assertCanAssignRole(actor.role, fresh.role)
      if (fresh.status !== "pending") return false
      const { count } = await tx.invite.updateMany({
        where: { id: inviteId, workshopId: user.workshopId, status: "pending" },
        data: { status: "revoked" },
      })
      return count === 1
    })
    if (!revoked) return fail(INVITE_NO_LONGER_VALID)
    await AuditLogAction(user.workshopId, user.id, "Invite", inviteId, "invite_revoked")
    revalidateMembers()
    return { ok: true }
  } catch (e) {
    return toErr(e)
  }
}

/** Change a member's role. Guards: self, rank, assign-rank, last-owner. */
export async function updateMemberRoleAction(userId: string, role: string): Promise<Result> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    const parsed = roleSchema.safeParse(role)
    if (!parsed.success) return fail("Geçersiz rol.")
    const newRole = parsed.data

    if (userId === user.id) return fail("Kendi rolünüzü değiştiremezsiniz.")
    assertCanAssignRole(user.role, newRole)

    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        workshopId: true,
        role: true,
        email: true,
        technicianId: true,
        teamId: true,
      },
    })
    assertWorkshopAccess(target, user.workshopId, "Kullanıcı")
    // Eşit ya da üst rütbeliye dokunulamaz (müdür → müdür/yönetici); yalnız yönetici eşitine dokunur (#1498).
    assertCanModifyMember(user.role, target!.role)

    // Rol yükseltme kapısı (BAK-40): kullanıcı adıyla açılmış e-postasız bir
    // hesap, e-posta eklenmeden owner/manager olamaz — fatura, şifre sıfırlama
    // ve sistem bildirimleri oraya gidiyor. DB'deki CHECK aynı kuralı zorluyor;
    // burası kullanıcıya ham kısıt hatası yerine anlaşılır bir cevap verir.
    if (!roleAllowedForUser(newRole, target!)) {
      // #1447: doğrulanmamış adres `User.email`'e yazılmaz, yani bu kapı bekleyen
      // adresi görmez — sahibe neyi beklediğini söyleyelim.
      const pending = await prisma.memberEmailVerification.findUnique({
        where: { userId },
        select: { email: true, expiresAt: true },
      })
      if (pending && isMemberEmailVerificationExpired(pending.expiresAt)) {
        return fail(
          `${ROLE_LABELS[newRole]} rolü için doğrulanmış e-posta zorunludur. ${pending.email} için doğrulama bağlantısının süresi doldu; ⋯ menüsünden “Doğrulamayı yeniden gönder” ile yeni bağlantı gönderin.`
        )
      }
      if (pending) {
        return fail(
          `${ROLE_LABELS[newRole]} rolü için doğrulanmış e-posta zorunludur. ${pending.email} için doğrulama bekleniyor; üye bağlantıya tıkladıktan sonra tekrar deneyin.`
        )
      }
      return fail(
        `${ROLE_LABELS[newRole]} rolü için e-posta adresi zorunludur. Kullanıcı satırındaki ⋯ menüsünden “E-posta ekle” ile e-posta ekleyip tekrar deneyin.`
      )
    }

    // Kilit, son-sahip koruması ve Technician eşitlemesi konsolla ortak (#1491).
    let from: { role: UserRole; teamId: string | null } = { role: target!.role, teamId: target!.teamId }
    let teamTo = target!.teamId
    await prisma.$transaction(async (tx) => {
      // Kilit + kilit altında taze satır + son-sahip koruması (#1491).
      const { target: fresh, actor } = await guardMemberRoleChangeAsActorTx(tx, {
        workshopId: user.workshopId,
        userId,
        newRole,
        actorId: user.id,
      })
      from = { role: fresh.role, teamId: fresh.teamId }
      await dropForeignPendingEmailVerification(tx, userId)
      // #1489: ekipli üyede etkin yetki ekipten gelir; rol değişince yeni rolün
      // ekibine taşı. Hedef ekibin izinleri atayanı aşıyorsa reddedilir. Aynı rol
      // yeniden kaydedilirse ekibe dokunulmaz.
      const roleChanged = from.role !== newRole
      const destination = roleChanged
        ? await resolveRoleDestination(tx, user.workshopId, newRole)
        : null
      if (destination) assertCanGrantTeam(actor, destination.permissions)
      await writeMemberTx(tx, {
        workshopId: user.workshopId,
        userId,
        data: destination ? { role: newRole, teamId: destination.teamId } : { role: newRole },
      })
      teamTo = destination ? destination.teamId : from.teamId
      await syncMembershipRole(tx, { userId, workshopId: user.workshopId, role: newRole })
      await syncTechnicianRoleTx(tx, { workshopId: user.workshopId, technicianId: fresh.technicianId, userId, role: newRole })
    })
    await AuditLogAction(
      user.workshopId,
      user.id,
      "User",
      userId,
      "member_role_changed",
      JSON.stringify({ from: from.role, to: newRole, teamFrom: from.teamId, teamTo })
    )
    revalidateMembers()
    return { ok: true }
  } catch (e) {
    return toErr(e)
  }
}

type MemberEditFresh = Awaited<ReturnType<typeof guardMemberEditAsActorTx>>

/**
 * Üye e-posta işlemlerinin kapsamı (#1507): Workshop kilidini alan bir işlem
 * açar, aktörün ve hedefin rolünü kilit altında yeniden okuyup rütbeyi sınar
 * (`guardMemberEditAsActorTx`), varsa ek kontrolü taze satırla koşar, sonra
 * doğrulama satırının okuma/yazımını AYNI işlemde yapar. Kilit öncesi okumalar
 * yalnız hızlı yoldur; yarışta eski rütbe kararıyla yazılmaz. Posta kapsam
 * dışında (kilit bırakıldıktan sonra) gönderilir.
 */
function memberEmailScope(
  actor: { id: string; workshopId: string },
  userId: string,
  check?: (fresh: MemberEditFresh) => void
): MemberEmailVerificationScope {
  return (run) =>
    prisma.$transaction(async (tx) => {
      const fresh = await guardMemberEditAsActorTx(tx, { workshopId: actor.workshopId, userId, actorId: actor.id })
      check?.(fresh)
      return run(tx)
    })
}

/**
 * Yeni adres için doğrulama isteği — ekleme (#1442) ve değiştirme (#1448) ortak
 * gövdesi. Kapı ve `assertCanManageTeam` çağıranda.
 *
 * #1447: adres DOĞRUDAN `User.email`'e yazılmaz. Bekleyen doğrulama olarak
 * saklanır ve adrese süreli, tek kullanımlık bir bağlantı gider; üye tıklayınca
 * adres hesaba bağlanır. O zamana kadar giriş, şifre sıfırlama ve rol kuralı
 * (BAK-40) adresi görmez — değiştirmede eski adres geçerli kalır. Aynı üyeye
 * yeni istek öncekinin üzerine yazar. Kullanıcı adı ve şifre DOKUNULMAZ.
 */
async function requestMemberEmail(
  actor: { id: string; role: UserRole; workshopId: string },
  userId: string,
  email: string,
  mode: "add" | "change"
): Promise<Result> {
  const parsed = addMemberEmailSchema.safeParse({ email })
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Geçersiz e-posta")
  const normalizedEmail = parsed.data.email

  if (!(await rateLimit(`member-email-verify:${actor.workshopId}`, 10, 15 * 60_000)).allowed) {
    return fail("Çok fazla doğrulama gönderdiniz. Lütfen biraz sonra tekrar deneyin.")
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      workshopId: true,
      role: true,
      email: true,
      username: true,
      firstName: true,
    },
  })
  assertWorkshopAccess(target, actor.workshopId, "Kullanıcı")

  const [emailOwner, invite, ws] = await Promise.all([
    prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, workshopId: true },
    }),
    prisma.invite.findUnique({
      where: { workshopId_email: { workshopId: actor.workshopId, email: normalizedEmail } },
      select: { status: true, expiresAt: true },
    }),
    prisma.workshop.findUnique({ where: { id: actor.workshopId }, select: { name: true } }),
  ])
  const hasLiveInvite = invite?.status === "pending" && !isInviteExpired(invite.expiresAt)
  const evaluate = (actorRole: UserRole, targetRule: { id: string; role: UserRole; email: string | null }) => {
    const ruleActor = { id: actor.id, role: actorRole, workshopId: actor.workshopId }
    return mode === "add"
      ? evaluateAddMemberEmail({ actor: ruleActor, target: targetRule, emailOwner, hasLiveInvite })
      : evaluateChangeMemberEmail({
          actor: ruleActor,
          target: targetRule,
          newEmail: normalizedEmail,
          emailOwner,
          hasLiveInvite,
        })
  }
  const reason = evaluate(actor.role, { id: target!.id, role: target!.role, email: target!.email })
  if (reason) return fail(reason)

  // Kilit altında: aktörün ve hedefin GÜNCEL rolüyle aynı kural yeniden koşar (#1507).
  const scope = memberEmailScope(actor, userId, (fresh) => {
    if (fresh.target.email !== target!.email) throw new UserFacingError(MEMBER_EMAIL_CHANGED_MEANWHILE)
    const freshReason = evaluate(fresh.actor.role, { id: target!.id, role: fresh.target.role, email: fresh.target.email })
    if (freshReason) throw new UserFacingError(freshReason)
  })
  const requested = await requestMemberEmailVerification({
    user: {
      id: target!.id,
      email: target!.email,
      firstName: target!.firstName,
      workshopId: target!.workshopId,
    },
    email: normalizedEmail,
    workshopName: ws?.name ?? "BakimX",
    requestedById: actor.id,
  }, { scope })
  // Aynı adrese canlı bağlantı varsa bu fiilen yeniden gönderimdir (#1447).
  if (requested.status === "cooldown") {
    return fail(`Yeni bağlantı için ${formatCooldownWait(requested.remainingMs)} bekleyin.`)
  }
  const { delivered } = requested

  await AuditLogAction(
    actor.workshopId,
    actor.id,
    "User",
    userId,
    mode === "add" ? "member_email_verification_sent" : "member_email_change_requested",
    JSON.stringify(
      mode === "add"
        ? { email: normalizedEmail, username: target!.username, delivered }
        : { previousEmail: target!.email, email: normalizedEmail, username: target!.username, delivered }
    )
  )
  revalidateMembers()
  return { ok: true, emailDelivered: delivered }
}

/** Kullanıcı adıyla açılmış (e-postasız) üyeye e-posta ekler (#1442, #1447). */
export async function addMemberEmailAction(userId: string, email: string): Promise<Result> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    return await requestMemberEmail(user, userId, email, "add")
  } catch (e) {
    return toErr(e, "E-posta eklenemedi")
  }
}

/**
 * E-postası olan üyenin adresini değiştirir (#1448). Yeni adres doğrulama
 * akışından geçer (#1447); üye onaylayana kadar mevcut adres geçerli kalır.
 * Onayda kullanılmamış şifre sıfırlama bağlantıları ölür, oturumlar sürer.
 */
export async function changeMemberEmailAction(userId: string, email: string): Promise<Result> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    return await requestMemberEmail(user, userId, email, "change")
  } catch (e) {
    return toErr(e, "E-posta değiştirilemedi")
  }
}

/**
 * Üyenin e-postasını kaldırır (#1448). Yalnız kullanıcı adı olan ve e-posta
 * zorunlu rolde (BAK-40) OLMAYAN, aktörden düşük rütbeli üyede; üye bundan
 * sonra kullanıcı adıyla girer. Bekleyen doğrulama ve kullanılmamış şifre
 * sıfırlama bağlantıları aynı işlemde ölür; açık oturumlar sürer. Kaldırılan
 * adrese bildirim gider.
 */
export async function removeMemberEmailAction(userId: string): Promise<Result> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, workshopId: true, role: true, email: true, username: true },
    })
    assertWorkshopAccess(target, user.workshopId, "Kullanıcı")
    const reason = evaluateRemoveMemberEmail({
      actor: { id: user.id, role: user.role, workshopId: user.workshopId },
      target: { id: target!.id, role: target!.role, email: target!.email, username: target!.username },
    })
    if (reason) return fail(reason)

    // Kilit altında aktörün ve hedefin güncel rolüyle yeniden sınanır; yazım
    // aynı işlemde, taze satırdaki adresle yapılır (#1507).
    const removed = await prisma.$transaction(async (tx) => {
      const fresh = await guardMemberEditAsActorTx(tx, { workshopId: user.workshopId, userId: target!.id, actorId: user.id })
      const freshReason = evaluateRemoveMemberEmail({
        actor: { id: user.id, role: fresh.actor.role, workshopId: user.workshopId },
        target: { id: target!.id, role: fresh.target.role, email: fresh.target.email, username: fresh.target.username },
      })
      if (freshReason) return { ok: false as const, error: freshReason }
      const email = fresh.target.email!
      const result = await removeMemberEmailTx(tx, {
        workshopId: user.workshopId,
        userId: target!.id,
        actorUserId: user.id,
        email,
        username: fresh.target.username,
        now: new Date(),
      })
      return result.ok ? { ok: true as const, email } : result
    })
    revalidateMembers()
    if (!removed.ok) return fail(removed.error)
    // Kaldırılan adrese bildirim: kayıttan SONRA, en-iyi-çaba (fırlatmaz);
    // sonucu ayrı denetim satırına düşer. Gönderim hatası kaldırmayı geri almaz.
    await sendMemberEmailChangeNotice({
      kind: "removed",
      to: removed.email,
      workshopId: user.workshopId,
      targetUserId: target!.id,
      actorUserId: user.id,
    })
    return { ok: true }
  } catch (e) {
    return toErr(e, "E-posta kaldırılamadı")
  }
}

/**
 * Hedef üye bekleyen doğrulama üzerinde işlem yapılabilir mi? (#1447)
 * Kiracı sınırı, kendi hesabı ve üst rütbe — `evaluateAddMemberEmail` ile aynı.
 */
async function loadVerificationTarget(
  userId: string,
  actor: { id: string; role: UserRole; workshopId: string }
): Promise<{ username: string | null } | Err> {
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, workshopId: true, role: true, username: true },
  })
  assertWorkshopAccess(target, actor.workshopId, "Kullanıcı")
  if (target!.id === actor.id) return fail(MEMBER_EMAIL_SELF)
  if (!canActOnMember(actor.role, target!.role)) return fail(MEMBER_EDIT_FORBIDDEN)
  return { username: target!.username }
}

/** Bekleyen e-posta doğrulaması için yeni bağlantı gönderir (#1447). */
export async function resendMemberEmailVerificationAction(userId: string): Promise<Result> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    const target = await loadVerificationTarget(userId, user)
    if ("ok" in target) return target

    if (!(await rateLimit(`member-email-verify:${user.workshopId}`, 10, 15 * 60_000)).allowed) {
      return fail("Çok fazla doğrulama gönderdiniz. Lütfen biraz sonra tekrar deneyin.")
    }

    const ws = await prisma.workshop.findUnique({
      where: { id: user.workshopId },
      select: { name: true },
    })
    const result = await resendMemberEmailVerification(userId, ws?.name ?? "BakimX", {
      scope: memberEmailScope(user, userId),
    })
    if (result.status === "not_found") return fail(MEMBER_EMAIL_VERIFICATION_NOT_FOUND)
    if (result.status === "cooldown") {
      return fail(`Yeni bağlantı için ${formatCooldownWait(result.remainingMs)} bekleyin.`)
    }
    if (result.status === "stale") {
      revalidateMembers()
      return fail(MEMBER_EMAIL_CHANGED_MEANWHILE)
    }
    if (result.status === "email_taken") {
      revalidateMembers()
      return fail(memberEmailConflictMessage(result.ownerWorkshopId, user.workshopId))
    }
    if (result.status === "revoked") {
      revalidateMembers()
      return fail(MEMBER_EMAIL_REQUEST_REVOKED)
    }

    await AuditLogAction(
      user.workshopId,
      user.id,
      "User",
      userId,
      "member_email_verification_resent",
      JSON.stringify({ email: result.email, username: target.username, delivered: result.delivered })
    )
    revalidateMembers()
    return { ok: true, emailDelivered: result.delivered }
  } catch (e) {
    return toErr(e, "Doğrulama e-postası gönderilemedi")
  }
}

/** Bekleyen e-posta doğrulamasını iptal eder; bağlantı hemen ölür (#1447). */
export async function cancelMemberEmailVerificationAction(userId: string): Promise<Result> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    const target = await loadVerificationTarget(userId, user)
    if ("ok" in target) return target

    const { email } = await cancelMemberEmailVerification(userId, { scope: memberEmailScope(user, userId) })
    if (!email) return fail(MEMBER_EMAIL_VERIFICATION_NOT_FOUND)

    await AuditLogAction(
      user.workshopId,
      user.id,
      "User",
      userId,
      "member_email_verification_cancelled",
      JSON.stringify({ email, username: target.username })
    )
    revalidateMembers()
    return { ok: true }
  } catch (e) {
    return toErr(e, "Doğrulama iptal edilemedi")
  }
}

/** Activate / deactivate a member's seat. Guards: self, rank, last-owner. */
export async function setMemberActiveAction(userId: string, isActive: boolean): Promise<Result> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    if (userId === user.id) return fail("Kendinizi devre dışı bırakamazsınız.")

    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, workshopId: true, role: true, technicianId: true },
    })
    assertWorkshopAccess(target, user.workshopId, "Kullanıcı")
    assertCanModifyMember(user.role, target!.role)

    await prisma.$transaction(async (tx) => {
      const { target: fresh } = await guardMemberActiveChangeAsActorTx(tx, {
        workshopId: user.workshopId,
        userId,
        isActive,
        actorId: user.id,
      })
      await dropForeignPendingEmailVerification(tx, userId)
      await writeMemberTx(tx, { workshopId: user.workshopId, userId, data: { isActive } })
      await syncMembershipActive(tx, { userIds: [userId], workshopId: user.workshopId, isActive })
      await syncTechnicianActiveTx(tx, { workshopId: user.workshopId, technicianId: fresh.technicianId, userId, isActive })
    })
    await AuditLogAction(
      user.workshopId,
      user.id,
      "User",
      userId,
      isActive ? "member_activated" : "member_deactivated"
    )
    revalidateMembers()
    return { ok: true }
  } catch (e) {
    return toErr(e)
  }
}

/**
 * Kullanıcı adı bu iş yerinde müsait mi? (BAK-37)
 *
 * Salt-okunur; formda debounce ile çağrılır. Kapsam KENDİ tenant'ı olduğu için
 * bilgi sızıntısı yok — sahibin zaten ekip listesinde gördüğü şeyi söylüyor.
 * Yine de `team.manage` isteriz: kullanıcı adı listesi, davet edilmemiş birinin
 * işine yarayacak bir bilgi değil.
 */
export async function checkUsernameAvailabilityAction(
  value: string
): Promise<{ available: boolean; error?: string }> {
  const { user } = await requireFeatureWorkshop("team")
  try {
    assertCanManageTeam(user)
  } catch {
    return { available: false, error: "Bu işlem için yetkiniz yok." }
  }

  // Tuş başına bir sorgu atılmasın diye üst sınır; form zaten debounce'lu.
  if (!(await rateLimit(`username-check:${user.id}`, 60, 60_000)).allowed) {
    return { available: false, error: "Çok fazla deneme. Bir dakika sonra tekrar deneyin." }
  }

  const username = normalizeUsername(value)
  if (username.length < USERNAME_MIN_LENGTH) {
    return { available: false, error: `En az ${USERNAME_MIN_LENGTH} karakter olmalıdır` }
  }
  if (username.length > USERNAME_MAX_LENGTH) {
    return { available: false, error: `En fazla ${USERNAME_MAX_LENGTH} karakter olabilir` }
  }
  if (!isValidUsername(username)) {
    return { available: false, error: USERNAME_FORMAT_MESSAGE }
  }

  const taken = await prisma.user.findUnique({
    where: { workshopId_username: { workshopId: user.workshopId, username } },
    select: { id: true },
  })
  return taken ? { available: false, error: USERNAME_TAKEN_MESSAGE } : { available: true }
}

/**
 * E-postası olmayan bir usta/çırak hesabı açar ve TEK SEFERLİK geçici şifresini
 * döndürür (BAK-37).
 *
 * Mevcut e-posta davet akışı (`inviteMemberAction`) olduğu gibi duruyor — büro
 * personeli ve müdürler oradan gelir. İkisi yan yana çalışır.
 *
 * Koltuk davranışı değişmiyor: kullanıcı adıyla giren personel de NORMAL koltuk
 * sayılır, aynı `assertSeatAvailableTx` kapısından geçer. Bu kritik: `starter`
 * paketinde limit 1'dir, yani o atölye hiç alt kullanıcı açamaz ve hata mesajı
 * bunu açıkça söyleyip yükseltmeye yönlendirir (bkz. `seatLimitMessage`).
 */
export async function createLocalMemberAction(formData: FormData): Promise<CredentialsResult> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)

    const parsed = localMemberSchema.safeParse({
      firstName: String(formData.get("firstName") ?? ""),
      lastName: String(formData.get("lastName") ?? ""),
      username: String(formData.get("username") ?? ""),
      role: String(formData.get("role") ?? "usta"),
    })
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Geçersiz bilgiler")
    }
    const { firstName, lastName, role } = parsed.data
    const technicianId = String(formData.get("technicianId") ?? "").trim() || null
    const username = normalizeUsername(parsed.data.username)
    if (!isValidUsername(username)) return fail(USERNAME_FORMAT_MESSAGE)

    // Rol kapısı korunur: kimse kendinden yüksek rol atayamaz. `owner`/`manager`
    // zaten şemadan geçemez (e-posta zorunlu).
    assertCanAssignRole(user.role, role)
    await assertCanGrantRole(prisma, user, user.workshopId, role)

    // Şifre yalnız BURADA düz metin olarak var: hash'i DB'ye, kendisi tek bir
    // cevapla arayüze gider. Hiçbir log/audit satırına yazılmaz.
    const tempPassword = generateTempPassword()
    const passwordHash = await bcrypt.hash(tempPassword, 12)

    const created = await prisma.$transaction(async (tx) => {
      // Koltuk tüketen tüm işlemler tek kaynağa serileşsin (mevcut desen).
      await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${user.workshopId} FOR UPDATE`
      const actor = await readActorTx(tx, { workshopId: user.workshopId, actorId: user.id })
      assertCanAssignRole(actor.role, role)
      assertCanManageTeam(actor)
      await assertCanGrantRole(tx, actor, user.workshopId, role)
      await assertSeatAvailableTx(tx, user.workshopId)

      const technician = technicianId
        ? await tx.technician.findFirst({
            where: {
              id: technicianId,
              workshopId: user.workshopId,
              linkedUsers: { none: {} },
            },
          })
        : await tx.technician.create({
            data: {
              workshopId: user.workshopId,
              fullName: personnelName(firstName, lastName, username),
              phone: "",
              role: technicianRoleForUser(role),
            },
          })
      if (!technician) throw new Error("Personel kaydı bulunamadı veya başka bir hesaba bağlı.")
      if (technicianId) {
        await tx.technician.update({
          where: { id: technician.id },
          data: {
            fullName: personnelName(firstName, lastName, username),
            role: technicianRoleForUser(role),
            isActive: true,
          },
        })
      }
      const created = await tx.user.create({
        data: {
          teamId: await defaultTeamIdForRole(tx, user.workshopId, role),
          email: null,
          username,
          password: passwordHash,
          firstName,
          lastName,
          workshopId: user.workshopId,
          role,
          isActive: true,
          mustChangePassword: true,
          technicianId: technician.id,
        },
        select: { id: true, firstName: true, lastName: true, username: true },
      })
      await tx.workshopMembership.create({
        data: {
          userId: created.id,
          workshopId: user.workshopId,
          role,
          isActive: true,
        },
      })
      return created
    })

    await AuditLogAction(
      user.workshopId,
      user.id,
      "User",
      created.id,
      "member_created_local",
      JSON.stringify({ username, role })
    )

    revalidateMembers()
    return {
      ok: true,
      credentials: {
        fullName: `${firstName} ${lastName}`.trim(),
        username,
        tempPassword,
      },
    }
  } catch (e) {
    if (isUsernameConflict(e)) return fail(USERNAME_TAKEN_MESSAGE)
    return toErr(e, "Kullanıcı oluşturulamadı")
  }
}

/**
 * E-postasız bir üyenin şifresini sıfırlar: yeni geçici şifre üretilir ve
 * `mustChangePassword` tekrar dolar (BAK-37).
 *
 * Bu yol e-postası olan üyeler için KAPALIDIR — onların "şifremi unuttum"
 * akışı var ve panelden şifre üretmek, e-postası olan bir hesabı sahibine
 * haber vermeden devralmanın kısa yolu olurdu. E-postayı kaldırmak
 * (`removeMemberEmailAction`, #1448) bu yolu BİLEREK açar: kullanıcı adıyla
 * giren üyenin şifresini artık panel sıfırlar. Kaldırma rütbe kapısından geçer
 * ve kaldırılan adrese bildirim gider — üye habersiz kalmaz.
 */
const RESET_PASSWORD_HAS_EMAIL =
  "Bu kullanıcının e-posta adresi var; şifresini “Şifremi unuttum” ile kendisi sıfırlayabilir."

export async function resetMemberPasswordAction(userId: string): Promise<CredentialsResult> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    if (userId === user.id) {
      return fail("Kendi şifrenizi buradan sıfırlayamazsınız.")
    }

    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        workshopId: true,
        role: true,
        email: true,
        username: true,
        firstName: true,
        lastName: true,
      },
    })
    assertWorkshopAccess(target, user.workshopId, "Kullanıcı")
    assertCanModifyMember(user.role, target!.role)
    if (target!.email || !target!.username) {
      return fail(RESET_PASSWORD_HAS_EMAIL)
    }

    const tempPassword = generateTempPassword()
    const passwordHash = await bcrypt.hash(tempPassword, 12)
    // Rütbe ve e-posta durumu kilit altındaki taze satırdan yeniden sınanır (#1498):
    // bu arada rol yükselmiş ya da e-posta eklenmiş olabilir.
    await prisma.$transaction(async (tx) => {
      const { target: fresh } = await guardMemberEditAsActorTx(tx, {
        workshopId: user.workshopId,
        userId: target!.id,
        actorId: user.id,
      })
      if (fresh.email || !fresh.username) throw new UserFacingError(RESET_PASSWORD_HAS_EMAIL)
      await writeMemberTx(tx, {
        workshopId: user.workshopId,
        userId: target!.id,
        data: { password: passwordHash, mustChangePassword: true },
      })
    })

    await AuditLogAction(
      user.workshopId,
      user.id,
      "User",
      target!.id,
      "member_password_reset",
      JSON.stringify({ username: target!.username })
    )

    revalidateMembers()
    return {
      ok: true,
      credentials: {
        fullName:
          `${target!.firstName ?? ""} ${target!.lastName ?? ""}`.trim() || target!.username!,
        username: target!.username!,
        tempPassword,
      },
    }
  } catch (e) {
    return toErr(e, "Şifre sıfırlanamadı")
  }
}

/**
 * Kullanıcıyı teknicyen kaydıyla eşleştir ya da bağı kaldır (BAK-39).
 *
 * Bağlı kullanıcılar teknisyen panelinde kendi işlerini görür; bağlı olmayan
 * kullanıcılar URL parametresine veya ilk teknisyene düşer.
 */
export async function setMemberTechnicianAction(
  userId: string,
  technicianId: string | null
): Promise<Result> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    if (userId === user.id) return fail("Kendi personel bağlantınızı buradan değiştiremezsiniz.")

    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, workshopId: true, role: true },
    })
    assertWorkshopAccess(target, user.workshopId, "Kullanıcı")
    assertCanModifyMember(user.role, target!.role)

    await prisma.$transaction(async (tx) => {
      await guardMemberEditAsActorTx(tx, { workshopId: user.workshopId, userId, actorId: user.id })
      // #1500: satır bu atölyede olmalı ve başka kullanıcıya bağlı olmamalı (kilit altında).
      if (technicianId) await assertTechnicianLinkableTx(tx, { workshopId: user.workshopId, technicianId, userId })
      await writeMemberTx(tx, { workshopId: user.workshopId, userId, data: { technicianId } })
    })

    await AuditLogAction(
      user.workshopId,
      user.id,
      "User",
      userId,
      "member_technician_linked",
      JSON.stringify({ technicianId })
    )

    revalidateMembers()
    return { ok: true }
  } catch (e) {
    return toErr(e)
  }
}

export async function assignMemberTeamAction(userId: string, teamId: string): Promise<Result> {
  const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    if (userId === user.id) return fail("Kendi ekibinizi buradan değiştiremezsiniz.")
    const [target, team] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, workshopId: true, role: true },
      }),
      prisma.workshopTeam.findFirst({
        where: { id: teamId, workshopId: user.workshopId },
        select: { id: true, name: true, permissions: true },
      }),
    ])
    assertWorkshopAccess(target, user.workshopId, "Kullanıcı")
    if (!team) return fail("Ekip bulunamadı.")
    assertCanGrantTeam(user, parsePermissions(team.permissions))
    if (target!.role === "owner") return fail("Yöneticinin yetkisi ekibe bağlanmaz.")
    assertCanModifyMember(user.role, target!.role)
    await prisma.$transaction(async (tx) => {
      // Ekip silme ile serileşir (#1489): kilit altında rütbe ve ekibin varlığı yeniden sınanır.
      const { target: fresh, actor } = await guardMemberEditAsActorTx(tx, { workshopId: user.workshopId, userId, actorId: user.id })
      if (fresh.role === "owner") throw new UserFacingError("Yöneticinin yetkisi ekibe bağlanmaz.")
      const stillThere = await tx.workshopTeam.findFirst({
        where: { id: team.id, workshopId: user.workshopId },
        select: { id: true, permissions: true },
      })
      if (!stillThere) throw new UserFacingError("Ekip bulunamadı.")
      assertCanGrantTeam(actor, parsePermissions(stillThere.permissions))
      await writeMemberTx(tx, { workshopId: user.workshopId, userId, data: { teamId: team.id } })
    })
    await AuditLogAction(
      user.workshopId,
      user.id,
      "User",
      userId,
      "member_team_assigned",
      JSON.stringify({ teamId: team.id, teamName: team.name }),
    )
    revalidateMembers()
    return { ok: true }
  } catch (e) {
    return toErr(e)
  }
}
