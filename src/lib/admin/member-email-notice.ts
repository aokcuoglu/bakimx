import { memberEmailAddedBySupportEmail } from "@/lib/emails/system-emails"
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
 * Yönetim konsolundan bir üyeye e-posta eklendiğinde (#1450) iş yerinin TÜM
 * etkin sahiplerine bilgi e-postası gönderir. Doğrudan yazımın tespit
 * kontrolüdür: e-posta eklenen hesap şifre sıfırlamaya ve e-posta gerektiren
 * rollere açılır, sahip bunu konsoldan habersiz öğrenmemeli.
 *
 * Sahip tanımı `resolveOwnerRecipient` (#1213) ile aynıdır — üyelikle sahip
 * olanlar (ev atölyesi burası olup artık sahip olmayanın bayat üyeliği elenir)
 * ve ev atölyesi burası olan `User` sahipleri — ama tek alıcı değil hepsi:
 * bildirimin amacı haber vermek, birini seçmek değil. E-posta eklenen kullanıcı
 * alıcı değildir. Hiç sahip adresi yoksa iş yerinin kendi e-postasına düşer.
 *
 * En-iyi-çaba: `sendSystemEmail` fırlatmaz; okuma hatası çağıranın try/catch'ine
 * kalır — yazım zaten kaydedilmiştir.
 */
export async function notifyOwnersMemberEmailAdded(
  db: MemberEmailNoticeDb,
  i: { workshopId: string; targetUserId: string; memberLabel: string; email: string },
  deps?: SystemEmailDeps,
): Promise<MemberEmailNoticeResult> {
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
  if (!workshop) return { recipients: 0, sent: 0 }

  const recipients = new Set<string>()
  for (const owner of [...memberships.map((m) => m.user), ...homeOwners]) {
    if (owner.id === i.targetUserId || !owner.email) continue
    recipients.add(owner.email.toLowerCase())
  }
  const fallback = workshop.email?.toLowerCase()
  if (recipients.size === 0 && fallback && fallback !== i.email.toLowerCase()) recipients.add(fallback)

  const built = memberEmailAddedBySupportEmail({
    workshopName: workshop.name,
    memberLabel: i.memberLabel,
    email: i.email,
  })
  // `sendSystemEmail` fırlatmaz ({ ok } döner); paralel gönderim güvenli.
  const results = await Promise.all(
    [...recipients].map((to) =>
      sendSystemEmail(
        {
          to,
          subject: built.subject,
          html: built.html,
          workshopId: i.workshopId,
          templateKey: "member_email_added_by_support",
          audience: "workshop",
        },
        deps,
      ),
    ),
  )
  const sent = results.filter((r) => r.ok).length
  return { recipients: recipients.size, sent }
}
