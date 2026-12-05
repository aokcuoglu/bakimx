import { memberEmailAddedBySupportEmail, memberEmailUpdatedBySupportEmail, type BuiltEmail } from "@/lib/emails/system-emails"
import { sendSystemEmail, type SystemEmailDeps } from "@/lib/emails/send-system-email"

/** Alıcıları bulmak için gereken en küçük veritabanı yüzeyi (testte sahtelenir). */
export type MemberEmailNoticeDb = {
  workshop: {
    findUnique(args: {
      where: { id: string }
      select: { name: true; email: true }
    }): Promise<{ name: string; email: string | null } | null>
  }
  workshopMembership: {
    findMany(args: {
      where: {
        workshopId: string
        role: "owner"
        isActive: true
        user: { isActive: true; email: { not: null } }
        NOT: { user: { workshopId: string; role: { not: "owner" } } }
      }
      select: { user: { select: { id: true; email: true } } }
    }): Promise<{ user: { id: string; email: string | null } }[]>
  }
  user: {
    findMany(args: {
      where: { workshopId: string; role: "owner"; isActive: true; email: { not: null } }
      select: { id: true; email: true }
    }): Promise<{ id: string; email: string | null }[]>
  }
}

export type MemberEmailNoticeResult = { recipients: number; sent: number }

/**
 * Sahip bildirimi alıcılarını çözer (#1458; #1459 aynısını kullanır).
 *
 * Sahip tanımı `resolveOwnerRecipient` (#1213) ile aynıdır — üyelikle sahip
 * olanlar (ev atölyesi burası olup artık sahip olmayanın bayat üyeliği elenir)
 * ve ev atölyesi burası olan `User` sahipleri — ama tek alıcı değil hepsi:
 * bildirimin amacı haber vermek, birini seçmek değil. `excludeUserId` alıcı
 * değildir. Hiç sahip adresi yoksa iş yerinin kendi e-postasına düşer
 * (`excludeEmails`te değilse). İş yeri yoksa `null`.
 */
export async function resolveOwnerNoticeRecipients(
  db: MemberEmailNoticeDb,
  i: { workshopId: string; excludeUserId: string; excludeEmails?: readonly string[] },
): Promise<{ workshopName: string; recipients: string[] } | null> {
  const [workshop, memberships, homeOwners] = await Promise.all([
    db.workshop.findUnique({ where: { id: i.workshopId }, select: { name: true, email: true } }),
    db.workshopMembership.findMany({
      where: {
        workshopId: i.workshopId,
        role: "owner",
        isActive: true,
        user: { isActive: true, email: { not: null } },
        NOT: { user: { workshopId: i.workshopId, role: { not: "owner" } } },
      },
      select: { user: { select: { id: true, email: true } } },
    }),
    db.user.findMany({
      where: { workshopId: i.workshopId, role: "owner", isActive: true, email: { not: null } },
      select: { id: true, email: true },
    }),
  ])
  if (!workshop) return null

  const excluded = new Set((i.excludeEmails ?? []).map((e) => e.toLowerCase()))
  const recipients = new Set<string>()
  for (const owner of [...memberships.map((m) => m.user), ...homeOwners]) {
    if (owner.id === i.excludeUserId || !owner.email) continue
    const address = owner.email.toLowerCase()
    if (excluded.has(address)) continue
    recipients.add(address)
  }
  const fallback = workshop.email?.toLowerCase()
  if (recipients.size === 0 && fallback && !excluded.has(fallback)) recipients.add(fallback)
  return { workshopName: workshop.name, recipients: [...recipients] }
}

/**
 * Ortak sahip bildirimi gönderici: `resolveOwnerNoticeRecipients` ile alıcıları
 * bulur, `build({ workshopName })` ile e-postayı kurar ve hepsine paralel yollar.
 * Gönderim fırlatmaz (`sendSystemEmail` { ok } döner); okuma hatası çağıranın
 * try/catch'ine kalır. #1459 eski ve yeni adresi `excludeEmails`e verir.
 *
 * `sendOwnerMemberEmailNotice(db, { workshopId, excludeUserId, excludeEmails?,
 * templateKey, build }, deps?) => { recipients, sent }`
 */
export async function sendOwnerMemberEmailNotice(
  db: MemberEmailNoticeDb,
  i: {
    workshopId: string
    excludeUserId: string
    excludeEmails?: readonly string[]
    templateKey: string
    build: (ctx: { workshopName: string }) => BuiltEmail
  },
  deps?: SystemEmailDeps,
): Promise<MemberEmailNoticeResult> {
  const resolved = await resolveOwnerNoticeRecipients(db, i)
  if (!resolved) return { recipients: 0, sent: 0 }
  const built = i.build({ workshopName: resolved.workshopName })
  const results = await Promise.all(
    resolved.recipients.map((to) =>
      sendSystemEmail(
        {
          to,
          subject: built.subject,
          html: built.html,
          workshopId: i.workshopId,
          templateKey: i.templateKey,
          audience: "workshop",
        },
        deps,
      ),
    ),
  )
  return { recipients: resolved.recipients.length, sent: results.filter((r) => r.ok).length }
}

/**
 * Yönetim konsolundan bir üyeye e-posta eklendiğinde (#1450) iş yerinin TÜM
 * etkin sahiplerine bilgi e-postası gönderir. Doğrudan yazımın tespit
 * kontrolüdür: e-posta eklenen hesap şifre sıfırlamaya ve e-posta gerektiren
 * rollere açılır, sahip bunu konsoldan habersiz öğrenmemeli. E-posta eklenen
 * kullanıcı alıcı değildir.
 *
 * En-iyi-çaba: `sendSystemEmail` fırlatmaz; okuma hatası çağıranın try/catch'ine
 * kalır — yazım zaten kaydedilmiştir.
 */
export async function notifyOwnersMemberEmailAdded(
  db: MemberEmailNoticeDb,
  i: { workshopId: string; targetUserId: string; memberLabel: string; email: string },
  deps?: SystemEmailDeps,
): Promise<MemberEmailNoticeResult> {
  return sendOwnerMemberEmailNotice(
    db,
    {
      workshopId: i.workshopId,
      excludeUserId: i.targetUserId,
      excludeEmails: [i.email],
      templateKey: "member_email_added_by_support",
      build: ({ workshopName }) =>
        memberEmailAddedBySupportEmail({ workshopName, memberLabel: i.memberLabel, email: i.email }),
    },
    deps,
  )
}

/**
 * Konsoldan üyenin e-postası DEĞİŞTİRİLDİĞİNDE (#1459) iş yeri sahiplerine bilgi.
 * Eski ve yeni adres alıcı olmaz (eski adrese ayrı bildirim gider); hedef kullanıcı
 * da alıcı değildir.
 */
export async function notifyOwnersMemberEmailChanged(
  db: MemberEmailNoticeDb,
  i: {
    workshopId: string
    targetUserId: string
    memberLabel: string
    previousEmail: string
    email: string
    hasUsername: boolean
  },
  deps?: SystemEmailDeps,
): Promise<MemberEmailNoticeResult> {
  return sendOwnerMemberEmailNotice(
    db,
    {
      workshopId: i.workshopId,
      excludeUserId: i.targetUserId,
      excludeEmails: [i.previousEmail, i.email],
      templateKey: "member_email_changed_by_support",
      build: ({ workshopName }) =>
        memberEmailUpdatedBySupportEmail({
          kind: "changed",
          workshopName,
          memberLabel: i.memberLabel,
          previousEmail: i.previousEmail,
          email: i.email,
          hasUsername: i.hasUsername,
        }),
    },
    deps,
  )
}

/** Konsoldan üyenin e-postası KALDIRILDIĞINDA (#1459) iş yeri sahiplerine bilgi. */
export async function notifyOwnersMemberEmailRemoved(
  db: MemberEmailNoticeDb,
  i: { workshopId: string; targetUserId: string; memberLabel: string; previousEmail: string },
  deps?: SystemEmailDeps,
): Promise<MemberEmailNoticeResult> {
  return sendOwnerMemberEmailNotice(
    db,
    {
      workshopId: i.workshopId,
      excludeUserId: i.targetUserId,
      excludeEmails: [i.previousEmail],
      templateKey: "member_email_removed_by_support",
      build: ({ workshopName }) =>
        memberEmailUpdatedBySupportEmail({
          kind: "removed",
          workshopName,
          memberLabel: i.memberLabel,
          previousEmail: i.previousEmail,
        }),
    },
    deps,
  )
}
