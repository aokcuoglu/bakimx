import { renderEmailLayout } from "./layout"
import { formatMinor } from "@/lib/billing/pricing"

export interface BuiltEmail {
  subject: string
  html: string
}

function appUrl(): string {
  return process.env.APP_URL || "http://localhost:3001"
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function formatTrDate(d: Date): string {
  return d.toLocaleDateString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })
}

export function workshopApprovedEmail(p: { firstName: string; workshopName: string }): BuiltEmail {
  const name = escapeHtml(p.firstName || "Yetkili")
  const ws = escapeHtml(p.workshopName)
  return {
    subject: "BakimX hesabınız onaylandı 🎉",
    html: renderEmailLayout({
      heading: "Hesabınız onaylandı",
      bodyHtml:
        `<p style="margin:0 0 12px;">Merhaba ${name},</p>` +
        `<p style="margin:0 0 12px;"><strong>${ws}</strong> için BakimX başvurunuz onaylandı. 7 iş günlük ücretsiz deneme süreniz başladı.</p>` +
        `<p style="margin:0 0 12px;">Hemen giriş yaparak iş yerinizi kurmaya başlayabilirsiniz.</p>`,
      cta: { label: "Giriş Yap", url: `${appUrl()}/login` },
      footerNote: "Bu e-postayı, BakimX'e iş yeri başvurusu yaptığınız için aldınız.",
    }),
  }
}

export function workshopRejectedEmail(p: { firstName: string; workshopName: string }): BuiltEmail {
  const name = escapeHtml(p.firstName || "Yetkili")
  const ws = escapeHtml(p.workshopName)
  return {
    subject: "BakimX başvurunuz hakkında",
    html: renderEmailLayout({
      heading: "Başvurunuz onaylanmadı",
      bodyHtml:
        `<p style="margin:0 0 12px;">Merhaba ${name},</p>` +
        `<p style="margin:0 0 12px;"><strong>${ws}</strong> için yaptığınız BakimX başvurusu şu an için onaylanmadı.</p>` +
        `<p style="margin:0 0 12px;">Bunun bir hata olduğunu düşünüyorsanız veya sorularınız varsa bizimle iletişime geçebilirsiniz.</p>`,
      footerNote: "İletişim: hey@bakimx.com",
    }),
  }
}

/** Sent the moment e-mail verification succeeds (activateVerifiedWorkshop) — the
 *  pending workshop flips to approved and its 7-business-day trial starts right then. */
export function welcomeTrialEmail(p: {
  ownerName: string
  workshopName: string
  trialEndsAt: Date
}): BuiltEmail {
  const name = escapeHtml(p.ownerName || "Yetkili")
  const ws = escapeHtml(p.workshopName)
  const trialEndsFormatted = p.trialEndsAt.toLocaleDateString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })
  return {
    subject: "BakimX'e hoş geldiniz — 7 iş günlük denemeniz başladı",
    html: renderEmailLayout({
      heading: "Hesabınız hazır",
      bodyHtml:
        `<p style="margin:0 0 12px;">Merhaba ${name},</p>` +
        `<p style="margin:0 0 12px;"><strong>${ws}</strong> için BakimX hesabınız oluşturuldu ve kullanıma hazır. ` +
        `7 iş günlük ücretsiz deneme süreniz başladı; <strong>${trialEndsFormatted}</strong> tarihine kadar tüm özellikleri kullanabilirsiniz.</p>` +
        `<p style="margin:0 0 12px;">Hemen giriş yaparak iş yerinizi kurmaya başlayabilirsiniz.</p>`,
      cta: { label: "Giriş Yap", url: `${appUrl()}/login` },
      footerNote: `Deneme süreniz bittiğinde size uygun bir paket seçebilirsiniz: <a href="${appUrl()}/settings/plans">${appUrl()}/settings/plans</a>`,
    }),
  }
}

export function newApplicationAdminEmail(p: {
  workshopName: string
  ownerName: string
  email: string
  phone: string
  city: string
}): BuiltEmail {
  const ws = escapeHtml(p.workshopName)
  const owner = escapeHtml(p.ownerName)
  const email = escapeHtml(p.email)
  const phone = escapeHtml(p.phone)
  const city = escapeHtml(p.city)
  return {
    subject: `Yeni iş yeri kaydı: ${p.workshopName}`,
    html: renderEmailLayout({
      heading: "Yeni iş yeri kaydı",
      bodyHtml:
        `<p style="margin:0 0 12px;">Yeni bir BakimX iş yeri kaydı oluşturuldu. Hesap e-posta doğrulaması bekliyor; ücretsiz deneme henüz başlamadı:</p>` +
        `<p style="margin:0 0 4px;"><strong>İş yeri:</strong> ${ws}</p>` +
        `<p style="margin:0 0 4px;"><strong>Yetkili:</strong> ${owner}</p>` +
        `<p style="margin:0 0 4px;"><strong>E-posta:</strong> ${email}</p>` +
        `<p style="margin:0 0 4px;"><strong>Telefon:</strong> ${phone}</p>` +
        `<p style="margin:0 0 12px;"><strong>Şehir:</strong> ${city}</p>`,
      cta: { label: "Kaydı incele", url: `${appUrl()}/admin` },
    }),
  }
}

/** Internal ops alert to the founders (ADMIN_EMAILS) — not tenant-scoped. Used
 *  for system-health issues like a failed or stale cron run. */
export function founderAlertEmail(p: { title: string; detail: string }): BuiltEmail {
  const title = escapeHtml(p.title)
  const detail = escapeHtml(p.detail)
  return {
    subject: `BakimX uyarı: ${p.title}`,
    html: renderEmailLayout({
      heading: "Sistem uyarısı",
      bodyHtml:
        `<p style="margin:0 0 12px;"><strong>${title}</strong></p>` +
        `<p style="margin:0 0 12px;">${detail}</p>`,
      cta: { label: "Sistem sağlığını gör", url: `${appUrl()}/admin/health` },
      footerNote: "Bu, BakimX yönetici ekibine giden otomatik bir sistem uyarısıdır.",
    }),
  }
}

/** Deneme süresinin bitişine yaklaşırken (T-3/T-1) ve bittiğinde (T-0) gönderilen
 *  uyarı — gerçek kalan gün sayısını gösterir (eşik değeri değil). */
export function trialExpiryWarningEmail(p: {
  ownerName: string
  workshopName: string
  daysLeft: number
  trialEndsAt: Date
}): BuiltEmail {
  const name = escapeHtml(p.ownerName || "Yetkili")
  const ws = escapeHtml(p.workshopName)
  const trialEndsFormatted = formatTrDate(p.trialEndsAt)
  const isExpired = p.daysLeft <= 0

  const heading = isExpired ? "Deneme süreniz sona erdi" : `Deneme sürenizin bitmesine ${p.daysLeft} iş günü kaldı`
  const bodyHtml = isExpired
    ? `<p style="margin:0 0 12px;">Merhaba ${name},</p>` +
      `<p style="margin:0 0 12px;"><strong>${ws}</strong> için 7 iş günlük ücretsiz deneme süreniz ${trialEndsFormatted} tarihinde sona erdi.</p>` +
      `<p style="margin:0 0 12px;">Üyeliğiniz donduruldu; mevcut verileriniz (müşteri, araç ve araç kabul kayıtlarınız) güvende. Bir paket seçtiğinizde kaldığınız yerden devam edebilirsiniz.</p>`
    : `<p style="margin:0 0 12px;">Merhaba ${name},</p>` +
      `<p style="margin:0 0 12px;"><strong>${ws}</strong> için 7 iş günlük ücretsiz deneme süreniz <strong>${trialEndsFormatted}</strong> tarihinde sona erecek.</p>` +
      `<p style="margin:0 0 12px;">Kesintisiz kullanmaya devam etmek için şimdi bir paket seçebilirsiniz.</p>`

  return {
    subject: heading,
    html: renderEmailLayout({
      heading,
      bodyHtml,
      cta: { label: "Paket seç", url: `${appUrl()}/checkout` },
      footerNote: "Bu, deneme sürenizle ilgili otomatik bir bilgilendirmedir.",
    }),
  }
}

/** Abonelik döneminin bitişine yaklaşırken (T-7/T-3/T-1) ve bittiğinde (T-0)
 *  gönderilen uyarı — gerçek kalan gün sayısını gösterir (eşik değeri değil). */
export function subscriptionExpiryWarningEmail(p: {
  ownerName: string
  workshopName: string
  daysLeft: number
  currentPeriodEnd: Date
  planTier: string
}): BuiltEmail {
  const name = escapeHtml(p.ownerName || "Yetkili")
  const ws = escapeHtml(p.workshopName)
  const periodEndFormatted = formatTrDate(p.currentPeriodEnd)
  const plan = escapeHtml(p.planTier)
  const isExpired = p.daysLeft <= 0

  const heading = isExpired ? "Aboneliğiniz sona erdi" : `Aboneliğinizin bitmesine ${p.daysLeft} gün kaldı`
  const bodyHtml = isExpired
    ? `<p style="margin:0 0 12px;">Merhaba ${name},</p>` +
      `<p style="margin:0 0 12px;"><strong>${ws}</strong> için <strong>${plan}</strong> paketi aboneliğiniz ${periodEndFormatted} tarihinde sona erdi.</p>` +
      `<p style="margin:0 0 12px;">Verileriniz güvende ve salt-okunur kilitte tutuluyor; aboneliğinizi yenilediğinizde kaldığınız yerden devam edebilirsiniz.</p>`
    : `<p style="margin:0 0 12px;">Merhaba ${name},</p>` +
      `<p style="margin:0 0 12px;"><strong>${ws}</strong> için <strong>${plan}</strong> paketi aboneliğiniz <strong>${periodEndFormatted}</strong> tarihinde sona erecek.</p>` +
      `<p style="margin:0 0 12px;">Kesintisiz kullanmaya devam etmek için şimdi yenileyebilirsiniz.</p>`

  return {
    subject: heading,
    html: renderEmailLayout({
      heading,
      bodyHtml,
      cta: { label: "Yenile", url: `${appUrl()}/checkout` },
      footerNote: "Bu, aboneliğinizle ilgili otomatik bir bilgilendirmedir.",
    }),
  }
}

/** Başarılı kart ödemesi sonrası gönderilen makbuz özeti. Yasal e-fatura DEĞİL
 *  (bkz. src/lib/billing/receipt.ts'in aynı dildeki uyarısı) — yalnızca
 *  bilgilendirme amaçlıdır. */
export function paymentReceiptEmail(p: {
  workshopName: string
  planLabel: string
  cycleLabel: string
  amountMinor: number
  maskedPan: string | null
  periodEnd: Date
  reference: string
  /** Ek özellik makbuzu: "Paket" / "Yeni dönem bitişi" yerine ek özellik etiketleri. */
  isAddon?: boolean
}): BuiltEmail {
  const ws = escapeHtml(p.workshopName)
  const planLabel = escapeHtml(p.planLabel)
  const cycleLabel = escapeHtml(p.cycleLabel)
  const amount = escapeHtml(formatMinor(p.amountMinor))
  const reference = escapeHtml(p.reference)
  const periodEndFormatted = formatTrDate(p.periodEnd)
  const maskedPanHtml = p.maskedPan
    ? `<p style="margin:0 0 4px;"><strong>Kart:</strong> ${escapeHtml(p.maskedPan)}</p>`
    : ""

  return {
    subject: "Ödemeniz alındı",
    html: renderEmailLayout({
      heading: "Ödemeniz alındı",
      bodyHtml:
        `<p style="margin:0 0 12px;">Merhaba,</p>` +
        `<p style="margin:0 0 12px;"><strong>${ws}</strong> için ödemeniz başarıyla alındı.</p>` +
        `<p style="margin:0 0 4px;"><strong>${p.isAddon ? "Ek özellik" : "Paket"}:</strong> ${planLabel} (${cycleLabel})</p>` +
        `<p style="margin:0 0 4px;"><strong>Tutar:</strong> ${amount}</p>` +
        maskedPanHtml +
        `<p style="margin:0 0 4px;"><strong>Referans:</strong> ${reference}</p>` +
        `<p style="margin:0 0 12px;"><strong>${p.isAddon ? "Geçerlilik bitişi" : "Yeni dönem bitişi"}:</strong> ${periodEndFormatted}</p>`,
      footerNote: "Bu bir bilgilendirme makbuzudur; yasal fatura ayrıca düzenlenir.",
    }),
  }
}

/** Destek ekibi bekleyen bir dönem sonu ek özellik iptalini kaldırdığında işyeri sahibine
 *  giden bilgilendirme (#1194). Özellik kapanmaz; dönem sonunda yenilenir. */
export function addonCancellationClearedEmail(p: {
  workshopName: string
  addonName: string
  /** Yalnız ek şube hakkı gibi adetli kalemlerde. */
  quantity?: number
  effectiveAt: Date
}): BuiltEmail {
  const ws = escapeHtml(p.workshopName)
  const addon = escapeHtml(p.addonName)
  const label = p.quantity && p.quantity > 1 ? `${addon} (${p.quantity} adet)` : addon
  return {
    subject: "Ek özellik iptaliniz kaldırıldı",
    html: renderEmailLayout({
      heading: "Ek özellik iptaliniz kaldırıldı",
      bodyHtml:
        `<p style="margin:0 0 12px;">Merhaba,</p>` +
        `<p style="margin:0 0 12px;"><strong>${ws}</strong> için ${formatTrDate(p.effectiveAt)} tarihinde sona erecek <strong>${label}</strong> iptali BakimX destek ekibi tarafından kaldırıldı.</p>` +
        `<p style="margin:0 0 12px;">Ek özellik açık kalmaya devam eder ve paket döneminin sonunda yenilenir. Plan ve ek özelliklerinizi dilediğiniz zaman Planlar sayfasından yönetebilirsiniz.</p>`,
      cta: { label: "Planlara Git", url: `${appUrl()}/settings/plans` },
      footerNote: "Bu e-postayı, iş yerinizin ek özellik aboneliği değiştiği için aldınız.",
    }),
  }
}

/** Destek ekibi kapalı bir şubeyi yeniden açtığında işyeri sahibine giden bilgilendirme (#1216).
 *  Açılan şube hesabın şube hakkından bir hak kullanır. */
export function branchReopenedEmail(p: { workshopName: string; branchName: string }): BuiltEmail {
  const ws = escapeHtml(p.workshopName)
  const branch = escapeHtml(p.branchName)
  return {
    subject: "Şubeniz yeniden açıldı",
    html: renderEmailLayout({
      heading: "Şubeniz yeniden açıldı",
      bodyHtml:
        `<p style="margin:0 0 12px;">Merhaba,</p>` +
        `<p style="margin:0 0 12px;"><strong>${ws}</strong> hesabınızdaki <strong>${branch}</strong> şubesi BakimX destek ekibi tarafından yeniden açıldı.</p>` +
        `<p style="margin:0 0 12px;">Bu şube, hesabınızdaki şube haklarından birini kullanır. Plan ve şube haklarınızı dilediğiniz zaman Planlar sayfasından yönetebilirsiniz.</p>`,
      cta: { label: "Planlara Git", url: `${appUrl()}/settings/plans` },
      footerNote: "Bu e-postayı, iş yerinizin şube durumu değiştiği için aldınız.",
    }),
  }
}

/** Yönetim konsolundan bir üyeye e-posta eklendiğinde iş yeri sahiplerine giden
 *  bilgi e-postası (#1450). Bu, doğrudan yazımın tespit kontrolüdür: e-posta
 *  eklenen hesap şifre sıfırlamaya açılır, sahip haberdar olmalı. */
export function memberEmailAddedBySupportEmail(p: {
  workshopName: string
  memberLabel: string
  email: string
}): BuiltEmail {
  const ws = escapeHtml(p.workshopName)
  const member = escapeHtml(p.memberLabel)
  const email = escapeHtml(p.email)
  return {
    subject: "Ekibinizdeki bir kullanıcıya e-posta eklendi",
    html: renderEmailLayout({
      heading: "Kullanıcıya e-posta eklendi",
      bodyHtml:
        `<p style="margin:0 0 12px;">Merhaba,</p>` +
        `<p style="margin:0 0 12px;"><strong>${ws}</strong> iş yerinizdeki <strong>${member}</strong> kullanıcısının hesabına BakimX destek ekibi tarafından <strong>${email}</strong> e-posta adresi eklendi.</p>` +
        `<p style="margin:0 0 12px;">Kullanıcı adıyla giriş aynen devam eder. Bu adres artık şifre sıfırlama bağlantısı alabilir ve e-posta gerektiren rollere atanabilir.</p>` +
        `<p style="margin:0 0 12px;color:#64748b;">Bu değişikliği siz istemediyseniz hemen hey@bakimx.com adresinden bize ulaşın.</p>`,
      cta: { label: "Ekibi Görüntüle", url: `${appUrl()}/settings/team` },
      footerNote: "Bu e-postayı, iş yerinizin sahibi olarak ekip hesaplarındaki değişiklikler için aldınız.",
    }),
  }
}

/** Yönetim konsolundan bir üyenin e-postası değiştirildiğinde / kaldırıldığında iş
 *  yeri sahiplerine giden bilgi e-postası (#1459). Doğrudan yazımın tespit
 *  kontrolüdür: yeni adres hesabı şifre sıfırlamaya açar. */
export function memberEmailUpdatedBySupportEmail(p: {
  kind: "changed" | "removed"
  workshopName: string
  memberLabel: string
  previousEmail: string
  email?: string
  /** Kullanıcı adı varsa giriş yolu sürer; yoksa (sahip/müdür) yeni adresle girer. */
  hasUsername?: boolean
}): BuiltEmail {
  const ws = escapeHtml(p.workshopName)
  const member = escapeHtml(p.memberLabel)
  const previous = escapeHtml(p.previousEmail)
  const changed = p.kind === "changed"
  const what = changed
    ? `<strong>${ws}</strong> iş yerinizdeki <strong>${member}</strong> kullanıcısının e-posta adresi BakimX destek ekibi tarafından <strong>${previous}</strong> adresinden <strong>${escapeHtml(p.email ?? "")}</strong> adresine değiştirildi.`
    : `<strong>${ws}</strong> iş yerinizdeki <strong>${member}</strong> kullanıcısının <strong>${previous}</strong> e-posta adresi BakimX destek ekibi tarafından hesaptan kaldırıldı.`
  const consequence = changed
    ? `${
        p.hasUsername === false
          ? "Kullanıcı bundan sonra yeni adresle giriş yapar."
          : "Kullanıcı adıyla giriş aynen devam eder."
      } Yeni adres artık şifre sıfırlama bağlantısı alabilir.`
    : "Kullanıcı bundan sonra kullanıcı adıyla giriş yapar."
  return {
    subject: changed
      ? "Ekibinizdeki bir kullanıcının e-postası değiştirildi"
      : "Ekibinizdeki bir kullanıcının e-postası kaldırıldı",
    html: renderEmailLayout({
      heading: changed ? "Kullanıcının e-postası değiştirildi" : "Kullanıcının e-postası kaldırıldı",
      bodyHtml:
        `<p style="margin:0 0 12px;">Merhaba,</p>` +
        `<p style="margin:0 0 12px;">${what}</p>` +
        `<p style="margin:0 0 12px;">${consequence}</p>` +
        `<p style="margin:0 0 12px;color:#64748b;">Bu değişikliği siz istemediyseniz hemen hey@bakimx.com adresinden bize ulaşın.</p>`,
      cta: { label: "Ekibi Görüntüle", url: `${appUrl()}/settings/members-and-teams/members` },
      footerNote: "Bu e-postayı, iş yerinizin sahibi olarak ekip hesaplarındaki değişiklikler için aldınız.",
    }),
  }
}

/** Üye KENDİ profilinden e-posta ekleyip doğruladığında iş yeri sahiplerine giden
 *  bilgi e-postası (#1458). Adres artık şifre sıfırlamaya ve e-posta gerektiren
 *  rollere açıktır; sahip haberdar olmalı. */
export function memberEmailSelfAddedOwnerNoticeEmail(p: {
  workshopName: string
  memberLabel: string
  email: string
}): BuiltEmail {
  const ws = escapeHtml(p.workshopName)
  const member = escapeHtml(p.memberLabel)
  const email = escapeHtml(p.email)
  return {
    subject: "Ekibinizdeki bir kullanıcı hesabına e-posta ekledi",
    html: renderEmailLayout({
      heading: "Kullanıcı e-posta adresini ekledi",
      bodyHtml:
        `<p style="margin:0 0 12px;">Merhaba,</p>` +
        `<p style="margin:0 0 12px;"><strong>${ws}</strong> iş yerinizdeki <strong>${member}</strong> kullanıcısı kendi hesabına <strong>${email}</strong> e-posta adresini ekledi ve doğruladı.</p>` +
        `<p style="margin:0 0 12px;">Kullanıcı adıyla giriş aynen devam eder. Bu adres artık şifre sıfırlama bağlantısı alabilir ve e-posta gerektiren rollere atanabilir.</p>` +
        `<p style="margin:0 0 12px;color:#64748b;">Bu değişiklik bilginiz dışındaysa Üyeler sayfasından kullanıcının e-postasını kaldırabilir ya da hey@bakimx.com adresinden bize ulaşabilirsiniz.</p>`,
      cta: { label: "Ekibi Görüntüle", url: `${appUrl()}/settings/members-and-teams/members` },
      footerNote: "Bu e-postayı, iş yerinizin sahibi olarak ekip hesaplarındaki değişiklikler için aldınız.",
    }),
  }
}

/**
 * Üyenin ESKİ adresine giden bildirim (#1448, #1456): adres değiştirildi ya da
 * hesaptan kaldırıldı. Ele geçirme girişiminin tespit kontrolüdür — üye
 * habersiz kalmasın. Yeni adres BİLEREK yazılmaz.
 */
export function memberEmailChangedNoticeEmail(p: {
  kind: "changed" | "removed"
  workshopName: string
  firstName?: string
  /** Değişikliği kim yaptı? Konsol yolunda BakimX destek ekibi (#1459); varsayılan kiracı. */
  initiatedBy?: "tenant" | "support"
}): BuiltEmail {
  const support = p.initiatedBy === "support"
  const greeting = p.firstName ? `Merhaba ${escapeHtml(p.firstName)},` : "Merhaba,"
  const ws = escapeHtml(p.workshopName)
  const changed = p.kind === "changed"
  const by = support ? " BakimX destek ekibi tarafından" : ""
  const what = changed
    ? `<strong>${ws}</strong> iş yerindeki BakimX hesabınızın e-posta adresi${by} değiştirildi. Bu adres artık hesabınıza bağlı değil.`
    : `<strong>${ws}</strong> iş yerindeki BakimX hesabınızdan bu e-posta adresi${by} kaldırıldı. Bu adres artık hesabınıza bağlı değil; girişte kullanıcı adınızı kullanırsınız.`
  return {
    subject: changed
      ? "BakimX — hesabınızın e-posta adresi değiştirildi"
      : "BakimX — e-posta adresiniz hesabınızdan kaldırıldı",
    html: renderEmailLayout({
      heading: changed ? "E-posta adresiniz değiştirildi" : "E-posta adresiniz kaldırıldı",
      bodyHtml:
        `<p style="margin:0 0 12px;">${greeting}</p>` +
        `<p style="margin:0 0 12px;">${what}</p>` +
        `<p style="margin:0 0 12px;">${
          support
            ? "Bu değişikliği siz istemediyseniz hemen hey@bakimx.com adresinden bize ulaşın."
            : "Bu değişikliği siz istemediyseniz iş yerinizin yöneticisiyle hemen iletişime geçin."
        }</p>`,
      footerNote: "Bu e-postayı, adresiniz bir BakimX hesabından çıkarıldığı için aldınız.",
    }),
  }
}

export function passwordResetEmail(p: { resetUrl: string; firstName?: string }): BuiltEmail {
  const name = escapeHtml(p.firstName || "Yetkili")
  return {
    subject: "BakimX şifre sıfırlama talebi",
    html: renderEmailLayout({
      heading: "Şifrenizi sıfırlayın",
      bodyHtml:
        `<p style="margin:0 0 12px;">Merhaba ${name},</p>` +
        `<p style="margin:0 0 12px;">BakimX hesabınız için bir şifre sıfırlama talebi aldık. Yeni şifrenizi belirlemek için aşağıdaki butona tıklayın.</p>` +
        `<p style="margin:0 0 12px;">Bu bağlantı <strong>1 saat</strong> boyunca geçerlidir.</p>` +
        `<p style="margin:0 0 12px;color:#64748b;">Bu talebi siz yapmadıysanız bu e-postayı yok sayabilirsiniz; şifreniz değişmez.</p>`,
      cta: { label: "Şifremi Sıfırla", url: p.resetUrl },
      footerNote: "Bu e-postayı, BakimX hesabınızda şifre sıfırlama talebi yapıldığı için aldınız.",
    }),
  }
}

/** Kayıt sonrası e-posta doğrulama linki — linke tıklayınca 7 iş günlük deneme
 *  başlar (bkz. activateVerifiedWorkshop). Kart provizyonunun yerini alır. */
export function verifyEmailEmail(p: { verifyUrl: string; firstName?: string }): BuiltEmail {
  const name = escapeHtml(p.firstName || "Yetkili")
  return {
    subject: "BakimX — e-posta adresinizi doğrulayın",
    html: renderEmailLayout({
      heading: "E-posta adresinizi doğrulayın",
      bodyHtml:
        `<p style="margin:0 0 12px;">Merhaba ${name},</p>` +
        `<p style="margin:0 0 12px;">BakimX ücretsiz denemenizi başlatmak için e-posta adresinizi doğrulamanız yeterli. Aşağıdaki butona tıkladığınızda <strong>7 iş günlük ücretsiz denemeniz</strong> hemen başlar. Kart bilgisi gerekmez.</p>` +
        `<p style="margin:0 0 12px;">Bu bağlantı <strong>48 saat</strong> boyunca geçerlidir.</p>` +
        `<p style="margin:0 0 12px;color:#64748b;">Bu talebi siz yapmadıysanız bu e-postayı yok sayabilirsiniz.</p>`,
      cta: { label: "E-postamı Doğrula ve Denemeyi Başlat", url: p.verifyUrl },
      footerNote: "Bu e-postayı, BakimX'e iş yeri kaydı başlattığınız için aldınız.",
    }),
  }
}

/** Atölye sahibinin kullanıcı adıyla açılmış üyeye eklediği adresin doğrulaması
 *  (#1447). Adres, üye bağlantıya tıklayana kadar hesaba BAĞLANMAZ. */
export function memberEmailVerificationEmail(p: {
  verifyUrl: string
  firstName?: string
  workshopName: string
  /** Hesapta zaten bir adres var ve bu adresle değişecek (#1448). */
  replacesEmail?: boolean
  /** #1449: kullanıcı adresi kendi profilinden eklediyse `"self"`; varsayılan iş yeri. */
  initiatedBy?: "workshop" | "self"
}): BuiltEmail {
  const greeting = p.firstName ? `Merhaba ${escapeHtml(p.firstName)},` : "Merhaba,"
  const ws = escapeHtml(p.workshopName)
  const self = p.initiatedBy === "self"
  const change = p.replacesEmail === true
  // 2×2 metin: ekleme/değiştirme (#1448) × iş yeri/kullanıcının kendisi (#1449).
  // Kendi adresini değiştirme bugün akışta yok (#1449 e-postası olan hesapta
  // self-servisi kapatır); metin yine de tutarlı kalsın.
  const verifyHint = "Adresin size ait olduğunu doğrulamak için aşağıdaki butona tıklayın."
  const intro = change
    ? self
      ? `<strong>${ws}</strong> iş yerindeki BakimX hesabınızın e-posta adresini bu adresle değiştirmek istediniz. ${verifyHint}`
      : `<strong>${ws}</strong> BakimX hesabınızın e-posta adresini bu adresle değiştirmek istiyor. ${verifyHint}`
    : self
      ? `<strong>${ws}</strong> iş yerindeki BakimX kullanıcı hesabınıza bu e-posta adresini eklemek istediniz. ${verifyHint}`
      : `<strong>${ws}</strong> bu e-posta adresini BakimX'teki kullanıcı hesabınıza eklemek istiyor. ${verifyHint}`
  const effect = change
    ? "Doğruladığınızda girişte ve şifre yenilemede bu adres kullanılır; eski adresiniz hesaptan çıkar."
    : `Doğrulamadan sonra şifrenizi unutursanız "Şifremi unuttum" ile bu adrese yenileme bağlantısı alabilirsiniz. Kullanıcı adınızla girişiniz aynen devam eder.`
  const footerNote = change
    ? self
      ? "Bu e-postayı, bir BakimX kullanıcısı bu adresi kendi hesabına bağlamak istediği için aldınız."
      : "Bu e-postayı, bir BakimX iş yeri bu adresi ekip üyesi hesabına bağlamak istediği için aldınız."
    : self
      ? "Bu e-postayı, bir BakimX kullanıcısı bu adresi kendi hesabına eklemek istediği için aldınız."
      : "Bu e-postayı, bir BakimX iş yeri bu adresi ekip üyesi hesabına eklemek istediği için aldınız."
  return {
    subject: "BakimX — e-posta adresinizi doğrulayın",
    html: renderEmailLayout({
      heading: "E-posta adresinizi doğrulayın",
      bodyHtml:
        `<p style="margin:0 0 12px;">${greeting}</p>` +
        `<p style="margin:0 0 12px;">${intro}</p>` +
        `<p style="margin:0 0 12px;">${effect}</p>` +
        `<p style="margin:0 0 12px;">Bu bağlantı <strong>7 gün</strong> geçerlidir.</p>` +
        `<p style="margin:0 0 12px;color:#64748b;">Bu talebi siz yapmadıysanız bu e-postayı yok sayabilirsiniz; adres hesaba bağlanmaz.</p>`,
      cta: { label: "E-postamı Doğrula", url: p.verifyUrl },
      footerNote,
    }),
  }
}
