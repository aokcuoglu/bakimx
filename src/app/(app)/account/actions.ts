"use server"

import bcrypt from "bcryptjs"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireIdentity, type AuthUser } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { AuditLogAction } from "@/lib/audit"
import { isInviteExpired } from "@/lib/invite"
import {
  evaluateAddOwnEmail,
  memberEmailConflictMessage,
  MEMBER_EMAIL_OWN_ALREADY_SET,
} from "@/lib/member-email-rules"
import { MEMBER_EMAIL_VERIFICATION_NOT_FOUND } from "@/lib/member-email-verification"
import {
  cancelMemberEmailVerification,
  requestMemberEmailVerification,
  resendMemberEmailVerification,
} from "@/lib/member-email-verification-service"
import { formatCooldownWait } from "@/lib/password-reset"
import { rateLimit } from "@/lib/rate-limit"
import { changePasswordSchema } from "@/lib/validations/auth"
import { addOwnEmailSchema } from "@/lib/validations/member-email"

type Result = { ok: true } | { ok: false; error: string }
type EmailResult = { ok: true; emailDelivered?: boolean } | { ok: false; error: string }

/** Mevcut şifre denemesi için üst sınır — panelden şifre kırma denemesini keser. */
const MAX_ATTEMPTS = 10
const ATTEMPT_WINDOW_MS = 15 * 60_000
const TOO_MANY_ATTEMPTS = "Çok fazla deneme yaptınız. Lütfen daha sonra tekrar deneyin."

/**
 * Kullanıcının kendi şifresini değiştirmesi (BAK-37).
 *
 * Geçici şifreyle açılmış hesabın kilidini açan TEK yol budur: sahip ekip
 * panelinden şifre üretir, kullanıcı onunla girer ve `(app)/layout.tsx` onu
 * doğrudan bu forma düşürür.
 *
 * `requireWritableWorkshop` kapısından BİLEREK geçmez:
 *  - kapı `mustChangePassword` dolu olan kullanıcıyı reddediyor (bkz.
 *    `assertPasswordChanged`), yani bu action oradan geçseydi kullanıcı kilidi
 *    hiç açamazdı — sonsuz döngü;
 *  - kendi şifresini değiştirmek bir izin (`Permission`) gerektirmez, her rol
 *    yapabilmeli;
 *  - plan kilidi altındaki bir hesabın da şifresini değiştirebilmesi doğru
 *    davranış (kimlik işlemi, kiracı verisi mutasyonu değil).
 * Bu muafiyet `src/lib/rbac-coverage.test.ts` ALLOWLIST'inde gerekçesiyle kayıtlı.
 */
export async function changeOwnPasswordAction(formData: FormData): Promise<Result> {
  const user = await requireIdentity()

  if (!(await rateLimit(`pwchange:${user.id}`, MAX_ATTEMPTS, ATTEMPT_WINDOW_MS)).allowed) {
    return { ok: false, error: TOO_MANY_ATTEMPTS }
  }

  const parsed = changePasswordSchema.safeParse({
    currentPassword: String(formData.get("currentPassword") ?? ""),
    password: String(formData.get("password") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
  })
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz bilgiler" }
  }

  const record = await prisma.user.findUnique({
    where: { id: user.id },
    select: { password: true },
  })
  if (!record) return { ok: false, error: "Hesabınız bulunamadı." }

  if (!(await bcrypt.compare(parsed.data.currentPassword, record.password))) {
    return { ok: false, error: "Mevcut şifreniz hatalı." }
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 12)
  await prisma.user.update({
    where: { id: user.id },
    data: { password: passwordHash, mustChangePassword: false },
  })

  // Şifrenin kendisi DEĞİL, yalnızca olayın olduğu kaydedilir.
  await AuditLogAction(user.workshopId, user.id, "User", user.id, "password_changed")

  // Kapı `(app)/layout.tsx`'te oturum kullanıcısından okunuyor — önbellek
  // temizlenmezse kullanıcı şifreyi değiştirdiği hâlde aynı ekranda kalır.
  revalidatePath("/", "layout")
  revalidatePath("/settings/account")
  return { ok: true }
}

const updateProfileSchema = z.object({
  firstName: z.string().min(1, "Ad gerekli").max(50),
  lastName: z.string().min(1, "Soyad gerekli").max(50),
})

export async function updateOwnProfileAction(formData: FormData): Promise<Result> {
  const user = await requireIdentity()

  const parsed = updateProfileSchema.safeParse({
    firstName: String(formData.get("firstName") ?? "").trim(),
    lastName: String(formData.get("lastName") ?? "").trim(),
  })
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz bilgiler" }
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
    },
  })

  await AuditLogAction(user.workshopId, user.id, "User", user.id, "profile_updated")

  revalidatePath("/", "layout")
  revalidatePath("/settings/account")
  return { ok: true }
}

/** Profilden gönderilen doğrulama postası üst sınırı (kullanıcı başına, #1449). */
const SELF_EMAIL_MAX_SENDS = 5
const SELF_EMAIL_WINDOW_MS = 15 * 60_000
const SELF_EMAIL_TOO_MANY = "Çok fazla doğrulama gönderdiniz. Lütfen biraz sonra tekrar deneyin."

/**
 * Kendi e-postasını ekleme/doğrulama hangi oturumda yapılamaz? (#1449)
 *
 * - Destek (impersonation) oturumu: adres kullanıcının kimliğidir; destek
 *   personeli onun yerine hesaba adres bağlayamaz.
 * - Geçici şifreli hesap: `requireIdentity()` `mustChangePassword`'u denetlemez,
 *   layout yalnız şifre formunu gösterse de action doğrudan çağrılabilir.
 */
function emailSelfServiceBlock(user: AuthUser): string | null {
  if (user.impersonatorAdminId) return "Destek oturumunda e-posta işlemi yapılamaz."
  if (user.mustChangePassword) return "Önce şifrenizi değiştirin."
  return null
}

function revalidateOwnEmail() {
  revalidatePath("/settings/account")
  revalidatePath("/settings/members-and-teams/members")
}

/**
 * Kullanıcı adıyla açılmış hesabın kendi e-postasını profilden eklemesi (#1449).
 *
 * Adres doğrudan `User.email`'e YAZILMAZ: #1447'deki doğrulama satırına düşer
 * ve adrese tek kullanımlık bağlantı gider; kullanıcı tıklayınca hesaba bağlanır.
 * Mevcut şifre yeniden sorulur (açık kalmış oturumdan hesabı devralma yolu
 * olmasın) ve deneme sayısı şifre değiştirmeyle aynı kovayı paylaşır — iki
 * form, şifre tahmini için iki ayrı kapı olmasın.
 *
 * Hedef DAİMA oturumdaki kullanıcıdır; iş yeri kimliği oturumun etkin şubesi
 * değil kullanıcının ev atölyesidir (`User.workshopId`): ekip listesi ve davet
 * orada durur. `requireWritableWorkshop`'tan geçmez — kimlik işlemidir, izin
 * gerektirmez (bkz. `changeOwnPasswordAction`; rbac-coverage ALLOWLIST).
 */
export async function addOwnEmailAction(email: string, currentPassword: string): Promise<EmailResult> {
  const user = await requireIdentity()
  const blocked = emailSelfServiceBlock(user)
  if (blocked) return { ok: false, error: blocked }

  const parsed = addOwnEmailSchema.safeParse({ email, currentPassword })
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz bilgiler" }
  }
  const normalizedEmail = parsed.data.email

  if (!(await rateLimit(`pwchange:${user.id}`, MAX_ATTEMPTS, ATTEMPT_WINDOW_MS)).allowed) {
    return { ok: false, error: TOO_MANY_ATTEMPTS }
  }

  const record = await prisma.user.findUnique({
    where: { id: user.id },
    select: { password: true, email: true, username: true, firstName: true, workshopId: true },
  })
  if (!record) return { ok: false, error: "Hesabınız bulunamadı." }
  if (!(await bcrypt.compare(parsed.data.currentPassword, record.password))) {
    return { ok: false, error: "Mevcut şifreniz hatalı." }
  }

  if (!(await rateLimit(`member-email-self:${user.id}`, SELF_EMAIL_MAX_SENDS, SELF_EMAIL_WINDOW_MS)).allowed) {
    return { ok: false, error: SELF_EMAIL_TOO_MANY }
  }

  const [emailOwner, invite, ws] = await Promise.all([
    prisma.user.findUnique({ where: { email: normalizedEmail }, select: { workshopId: true } }),
    prisma.invite.findUnique({
      where: { workshopId_email: { workshopId: record.workshopId, email: normalizedEmail } },
      select: { status: true, expiresAt: true },
    }),
    prisma.workshop.findUnique({ where: { id: record.workshopId }, select: { name: true } }),
  ])
  const reason = evaluateAddOwnEmail({
    user: { email: record.email, workshopId: record.workshopId },
    emailOwner,
    hasLiveInvite: invite?.status === "pending" && !isInviteExpired(invite.expiresAt),
  })
  if (reason) return { ok: false, error: reason }

  const requested = await requestMemberEmailVerification({
    user: { id: user.id, email: record.email, firstName: record.firstName, workshopId: record.workshopId },
    email: normalizedEmail,
    workshopName: ws?.name ?? "BakimX",
    initiatedBy: "self",
  })
  if (requested.status === "cooldown") {
    return { ok: false, error: `Yeni bağlantı için ${formatCooldownWait(requested.remainingMs)} bekleyin.` }
  }
  const { delivered } = requested

  await AuditLogAction(
    record.workshopId,
    user.id,
    "User",
    user.id,
    "member_email_verification_sent",
    JSON.stringify({ email: normalizedEmail, username: record.username, delivered, self: true })
  )
  revalidateOwnEmail()
  return { ok: true, emailDelivered: delivered }
}

/** Profilden eklenen, bekleyen e-posta doğrulaması için yeni bağlantı (#1449). */
export async function resendOwnEmailVerificationAction(): Promise<EmailResult> {
  const user = await requireIdentity()
  const blocked = emailSelfServiceBlock(user)
  if (blocked) return { ok: false, error: blocked }

  if (!(await rateLimit(`member-email-self:${user.id}`, SELF_EMAIL_MAX_SENDS, SELF_EMAIL_WINDOW_MS)).allowed) {
    return { ok: false, error: SELF_EMAIL_TOO_MANY }
  }

  const record = await prisma.user.findUnique({
    where: { id: user.id },
    select: { username: true, workshopId: true, workshop: { select: { name: true } } },
  })
  if (!record) return { ok: false, error: "Hesabınız bulunamadı." }

  const result = await resendMemberEmailVerification(
    user.id,
    record.workshop.name,
    {},
    { initiatedBy: "self" }
  )
  if (result.status === "not_found") return { ok: false, error: MEMBER_EMAIL_VERIFICATION_NOT_FOUND }
  if (result.status === "cooldown") {
    return { ok: false, error: `Yeni bağlantı için ${formatCooldownWait(result.remainingMs)} bekleyin.` }
  }
  if (result.status === "stale") {
    revalidateOwnEmail()
    return { ok: false, error: MEMBER_EMAIL_OWN_ALREADY_SET }
  }
  if (result.status === "email_taken") {
    revalidateOwnEmail()
    return { ok: false, error: memberEmailConflictMessage(result.ownerWorkshopId, record.workshopId) }
  }

  await AuditLogAction(
    record.workshopId,
    user.id,
    "User",
    user.id,
    "member_email_verification_resent",
    JSON.stringify({ email: result.email, username: record.username, delivered: result.delivered, self: true })
  )
  revalidateOwnEmail()
  return { ok: true, emailDelivered: result.delivered }
}

/** Profilden eklenen, bekleyen e-posta doğrulamasını iptal eder; bağlantı hemen ölür (#1449). */
export async function cancelOwnEmailVerificationAction(): Promise<EmailResult> {
  const user = await requireIdentity()
  const blocked = emailSelfServiceBlock(user)
  if (blocked) return { ok: false, error: blocked }

  const { email } = await cancelMemberEmailVerification(user.id)
  if (!email) return { ok: false, error: MEMBER_EMAIL_VERIFICATION_NOT_FOUND }

  const record = await prisma.user.findUnique({
    where: { id: user.id },
    select: { username: true, workshopId: true },
  })
  await AuditLogAction(
    record?.workshopId ?? user.workshopId,
    user.id,
    "User",
    user.id,
    "member_email_verification_cancelled",
    JSON.stringify({ email, username: record?.username ?? null, self: true })
  )
  revalidateOwnEmail()
  return { ok: true }
}
