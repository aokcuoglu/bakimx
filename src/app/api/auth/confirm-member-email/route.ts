import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { z } from "zod/v4"
import { rateLimit } from "@/lib/rate-limit"
import { clientIpFromHeaders } from "@/lib/auth-login"
import { CONFIRM_MEMBER_EMAIL_MESSAGES } from "@/lib/member-email-verification"
import { confirmMemberEmailVerification } from "@/lib/member-email-verification-service"
import { ownerNoticeAfterVerified, sendMemberEmailSelfAddedNotice } from "@/lib/member-email-self-added-notice"
import { changeNoticeAfterVerified, sendMemberEmailChangeNotice } from "@/lib/member-email-change-notice"

const bodySchema = z.object({ token: z.string().min(20).max(200) })

/**
 * Üye e-postası doğrulama onayı (#1447) — oturumsuz, POST.
 *
 * Bağlantının kendisi (`/confirm-email/<token>`) yalnız bir sayfa açar; adres
 * hesaba ancak sayfadaki düğmeyle gelen bu POST ile bağlanır. GET ile yazmak
 * e-posta istemcilerinin bağlantı ön-yoklamasında doğrulamayı kendiliğinden
 * tamamlardı. Oturum okunmaz: kanıt token'ın kendisidir.
 *
 * #1448: onay bir DEĞİŞİKLİKSE eski adrese bildirim gider — kayıttan sonra,
 * en-iyi-çaba; gönderim hatası onayı geri almaz (fonksiyon fırlatmaz).
 * #1458: adres üyenin kendi profilinden eklendiyse iş yeri sahiplerine bildirim gider (aynı ilke).
 */
export async function POST(request: Request) {
  const ip = clientIpFromHeaders(request.headers)
  const limit = await rateLimit(`member-email-confirm-ip:${ip}`, 10, 15 * 60 * 1000)
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Çok fazla deneme yaptınız. Lütfen daha sonra tekrar deneyin." },
      { status: 429 },
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: CONFIRM_MEMBER_EMAIL_MESSAGES.invalid }, { status: 400 })
  }

  const result = await confirmMemberEmailVerification(parsed.data.token)
  if (result.status !== "verified") {
    return NextResponse.json({ error: CONFIRM_MEMBER_EMAIL_MESSAGES[result.status] }, { status: 400 })
  }

  const notice = changeNoticeAfterVerified(result)
  if (notice) await sendMemberEmailChangeNotice(notice)
  const ownerNotice = ownerNoticeAfterVerified(result)
  if (ownerNotice) await sendMemberEmailSelfAddedNotice(ownerNotice)

  revalidatePath("/settings/members-and-teams/members")
  // #1449: profilden eklenen adres onaylanınca profil sayfası da güncel görünsün.
  revalidatePath("/settings/account")
  return NextResponse.json({ ok: true })
}
