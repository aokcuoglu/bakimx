import { prisma } from "@/lib/db"
import { AuditLogAction } from "@/lib/audit"
import { sendSystemEmail } from "@/lib/emails/send-system-email"
import { memberEmailVerificationEmail } from "@/lib/emails/system-emails"
import { isUniqueConstraintError } from "@/lib/prisma-errors"
import { resendCooldownRemainingMs } from "@/lib/password-reset"
import {
  buildMemberEmailVerificationUrl,
  evaluateConfirmMemberEmail,
  generateMemberEmailToken,
  hashMemberEmailToken,
  memberEmailVerificationExpiry,
  type ConfirmMemberEmailFailure,
} from "@/lib/member-email-verification"

/**
 * Üye e-postası doğrulamasının veritabanı + posta çekirdeği (#1447).
 *
 * Kimlik doğrulama, rütbe kontrolü ve `revalidatePath` BURADA YOK — onlar
 * çağıranın işi (ekip ayarları action'ları; ileride #1448/#1449). Ham token
 * buradan dışarı çıkmaz: yalnız e-postanın gövdesine girer, çağıran bağlantıyı
 * göremez (`issuePasswordReset` ile aynı ilke).
 */

function appUrl(): string {
  return (process.env.APP_URL || "http://localhost:3001").replace(/\/$/, "")
}

async function deliverVerificationEmail(opts: {
  to: string
  token: string
  firstName: string | null
  workshopName: string
  workshopId: string
}): Promise<boolean> {
  const mail = memberEmailVerificationEmail({
    verifyUrl: buildMemberEmailVerificationUrl(appUrl(), opts.token),
    firstName: opts.firstName ?? undefined,
    workshopName: opts.workshopName,
  })
  const result = await sendSystemEmail({
    to: opts.to,
    subject: mail.subject,
    html: mail.html,
    workshopId: opts.workshopId,
    templateKey: "member_email_verification",
    audience: "workshop",
  })
  return result.ok
}

/**
 * Yalnız gönderim BAŞARILIYSA `lastSentAt` damgalanır: başarısız gönderimden
 * sonra sahip beklemeden yeniden gönderebilmeli. `tokenHash` koşulu, bu arada
 * yeni bir istek token'ı döndürdüyse eski gönderimin damgasını yazmaz.
 */
async function markSent(id: string, tokenHash: string): Promise<void> {
  await prisma.memberEmailVerification.updateMany({
    where: { id, tokenHash },
    data: { lastSentAt: new Date() },
  })
}

export type MemberEmailVerificationTarget = {
  id: string
  email: string | null
  firstName: string | null
  workshopId: string
}

/**
 * Bekleyen doğrulamayı yazar (kullanıcı başına tek satır; yeni istek öncekinin
 * üzerine yazar, eski bağlantı ölür) ve doğrulama e-postasını gönderir.
 */
export async function requestMemberEmailVerification(opts: {
  user: MemberEmailVerificationTarget
  email: string
  workshopName: string
}): Promise<{ delivered: boolean }> {
  const { token, tokenHash } = generateMemberEmailToken()
  const data = {
    email: opts.email,
    previousEmail: opts.user.email,
    tokenHash,
    expiresAt: memberEmailVerificationExpiry(),
    lastSentAt: null,
  }
  const row = await prisma.memberEmailVerification.upsert({
    where: { userId: opts.user.id },
    create: { userId: opts.user.id, ...data },
    update: data,
    select: { id: true },
  })
  const delivered = await deliverVerificationEmail({
    to: opts.email,
    token,
    firstName: opts.user.firstName,
    workshopName: opts.workshopName,
    workshopId: opts.user.workshopId,
  })
  if (delivered) await markSent(row.id, tokenHash)
  return { delivered }
}

export type ResendMemberEmailVerificationResult =
  | { status: "not_found" }
  | { status: "cooldown"; remainingMs: number }
  | { status: "stale" }
  | { status: "email_taken"; ownerWorkshopId: string }
  | { status: "sent"; delivered: boolean; email: string }

/**
 * Bekleyen doğrulama için yeni bağlantı gönderir (token ve süre yenilenir).
 *
 * Adres bu arada başka bir hesaba bağlandıysa ya da kullanıcının e-postası
 * değiştiyse bağlantı zaten onaylanamaz — satır silinir, posta gönderilmez.
 */
export async function resendMemberEmailVerification(
  userId: string,
  workshopName: string
): Promise<ResendMemberEmailVerificationResult> {
  const row = await prisma.memberEmailVerification.findUnique({
    where: { userId },
    select: {
      id: true,
      email: true,
      previousEmail: true,
      lastSentAt: true,
      user: { select: { email: true, firstName: true, workshopId: true } },
    },
  })
  if (!row) return { status: "not_found" }

  const remainingMs = resendCooldownRemainingMs(row.lastSentAt)
  if (remainingMs > 0) return { status: "cooldown", remainingMs }

  if ((row.user.email ?? null) !== (row.previousEmail ?? null)) {
    await prisma.memberEmailVerification.deleteMany({ where: { id: row.id } })
    return { status: "stale" }
  }
  const owner = await prisma.user.findUnique({
    where: { email: row.email },
    select: { id: true, workshopId: true },
  })
  if (owner && owner.id !== userId) {
    await prisma.memberEmailVerification.deleteMany({ where: { id: row.id } })
    return { status: "email_taken", ownerWorkshopId: owner.workshopId }
  }

  const { token, tokenHash } = generateMemberEmailToken()
  await prisma.memberEmailVerification.update({
    where: { id: row.id },
    data: { tokenHash, expiresAt: memberEmailVerificationExpiry(), lastSentAt: null },
  })
  const delivered = await deliverVerificationEmail({
    to: row.email,
    token,
    firstName: row.user.firstName,
    workshopName,
    workshopId: row.user.workshopId,
  })
  if (delivered) await markSent(row.id, tokenHash)
  return { status: "sent", delivered, email: row.email }
}

/** Bekleyen doğrulamayı siler; bağlantı hemen ölür. Silinen adresi döner. */
export async function cancelMemberEmailVerification(userId: string): Promise<{ email: string | null }> {
  const row = await prisma.memberEmailVerification.findUnique({
    where: { userId },
    select: { id: true, email: true },
  })
  if (!row) return { email: null }
  const { count } = await prisma.memberEmailVerification.deleteMany({ where: { id: row.id } })
  return { email: count > 0 ? row.email : null }
}

export type MemberEmailVerificationView =
  | { state: ConfirmMemberEmailFailure }
  | {
      state: "valid"
      email: string
      workshopName: string
      username: string | null
      firstName: string | null
    }

/** Doğrulama sayfası için: bağlantı onaylanabilir mi, kime ait? (Yazmaz.) */
export async function loadMemberEmailVerificationByToken(
  token: string
): Promise<MemberEmailVerificationView> {
  const row = await prisma.memberEmailVerification.findUnique({
    where: { tokenHash: hashMemberEmailToken(token) },
    select: {
      userId: true,
      email: true,
      previousEmail: true,
      expiresAt: true,
      user: {
        select: {
          email: true,
          username: true,
          firstName: true,
          workshop: { select: { name: true } },
        },
      },
    },
  })
  if (!row) return { state: "invalid" }
  const owner = await prisma.user.findUnique({ where: { email: row.email }, select: { id: true } })
  const decision = evaluateConfirmMemberEmail({
    row,
    currentUserEmail: row.user.email,
    emailOwnerId: owner?.id ?? null,
  })
  if (decision !== "ok") return { state: decision }
  return {
    state: "valid",
    email: row.email,
    workshopName: row.user.workshop.name,
    username: row.user.username,
    firstName: row.user.firstName,
  }
}

export type ConfirmMemberEmailResult =
  | { status: "verified"; userId: string; workshopId: string; email: string }
  | { status: ConfirmMemberEmailFailure }

/**
 * Bağlantıyı onaylar: adresi `User.email`'e taşır ve satırı siler.
 *
 * Tek transaction'da: satır `tokenHash` ile tüketilir (eşzamanlı iki tıklamadan
 * yalnız biri kazanır), kullanıcı karşılaştır-ve-yaz ile güncellenir (istekten
 * beri e-postası değiştiyse yazılmaz) ve aynı adres için başka üyelerde bekleyen,
 * artık onaylanamayacak satırlar temizlenir. Adres bu arada başka hesaba
 * bağlandıysa (`User.email` tekil, P2002) satır silinir.
 */
export async function confirmMemberEmailVerification(token: string): Promise<ConfirmMemberEmailResult> {
  const tokenHash = hashMemberEmailToken(token)
  const row = await prisma.memberEmailVerification.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      userId: true,
      email: true,
      previousEmail: true,
      expiresAt: true,
      user: { select: { email: true, username: true, workshopId: true } },
    },
  })
  if (!row) return { status: "invalid" }

  const owner = await prisma.user.findUnique({ where: { email: row.email }, select: { id: true } })
  const decision = evaluateConfirmMemberEmail({
    row,
    currentUserEmail: row.user.email,
    emailOwnerId: owner?.id ?? null,
  })
  if (decision === "expired") return { status: "expired" }
  if (decision !== "ok") {
    // Onaylanamayacak satır listede "bekliyor" görünmeye devam etmesin.
    if (decision === "stale" || decision === "email_taken") {
      await prisma.memberEmailVerification.deleteMany({ where: { id: row.id } })
    }
    return { status: decision }
  }

  let outcome: "verified" | "invalid" | "stale"
  try {
    outcome = await prisma.$transaction(async (tx) => {
      const consumed = await tx.memberEmailVerification.deleteMany({
        where: { id: row.id, tokenHash, expiresAt: { gt: new Date() } },
      })
      if (consumed.count === 0) return "invalid"
      const updated = await tx.user.updateMany({
        where: { id: row.userId, email: row.previousEmail },
        data: { email: row.email },
      })
      if (updated.count === 0) return "stale"
      await tx.memberEmailVerification.deleteMany({ where: { email: row.email } })
      return "verified"
    })
  } catch (e) {
    if (isUniqueConstraintError(e, "email")) {
      await prisma.memberEmailVerification.deleteMany({ where: { id: row.id } })
      return { status: "email_taken" }
    }
    throw e
  }
  if (outcome !== "verified") return { status: outcome }

  await AuditLogAction(
    row.user.workshopId,
    row.userId,
    "User",
    row.userId,
    "member_email_verified",
    JSON.stringify({ email: row.email, username: row.user.username })
  )
  return { status: "verified", userId: row.userId, workshopId: row.user.workshopId, email: row.email }
}
