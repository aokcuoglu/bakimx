import { expect, test } from "bun:test"
import {
  workshopApprovedEmail,
  workshopRejectedEmail,
  newApplicationAdminEmail,
  welcomeTrialEmail,
  trialExpiryWarningEmail,
  subscriptionExpiryWarningEmail,
  paymentReceiptEmail,
  addonCancellationClearedEmail,
  branchReopenedEmail,
  memberEmailAddedBySupportEmail,
  memberEmailUpdatedBySupportEmail,
  memberEmailSelfAddedOwnerNoticeEmail,
  passwordResetEmail,
  verifyEmailEmail,
  memberEmailVerificationEmail,
  memberEmailChangedNoticeEmail,
} from "./system-emails"

test("workshopApprovedEmail: giriş CTA'sı + 7 gün deneme mesajı", () => {
  const e = workshopApprovedEmail({ firstName: "Ali", workshopName: "Usta Oto" })
  expect(e.subject).toContain("onayland")
  expect(e.html).toContain("Ali")
  expect(e.html).toContain("Usta Oto")
  expect(e.html).toContain("/login")
  expect(e.html).toContain("7 iş gün")
})

test("workshopRejectedEmail: CTA yok, iletişim notu var", () => {
  const e = workshopRejectedEmail({ firstName: "Ali", workshopName: "Usta Oto" })
  expect(e.html).not.toContain("href=")
  expect(e.html).toContain("hey@bakimx.com")
})

test("newApplicationAdminEmail: başvuran alanları + admin CTA", () => {
  const e = newApplicationAdminEmail({
    workshopName: "Usta Oto",
    ownerName: "Ali Veli",
    email: "a@b.com",
    phone: "5551112233",
    city: "İzmir",
  })
  expect(e.html).toContain("a@b.com")
  expect(e.html).toContain("5551112233")
  expect(e.html).toContain("/admin")
})

test("welcomeTrialEmail: hoş geldin + deneme bitiş tarihi + giriş CTA'sı", () => {
  const trialEndsAt = new Date("2026-07-12T00:00:00.000Z")
  const e = welcomeTrialEmail({ ownerName: "Ali", workshopName: "Usta Oto", trialEndsAt })
  expect(e.subject.length).toBeGreaterThan(0)
  expect(e.html.length).toBeGreaterThan(0)
  expect(e.html).toContain("Ali")
  expect(e.html).toContain("Usta Oto")
  expect(e.html).toContain("/login")
  expect(e.html).toContain("7 iş gün")
  expect(e.html).toContain("12.07.2026")
  expect(e.html).toContain("/settings/plans")
})

test("welcomeTrialEmail: kullanıcı değerlerini HTML-escape eder", () => {
  const e = welcomeTrialEmail({
    ownerName: "<script>",
    workshopName: "A&B",
    trialEndsAt: new Date("2026-07-12T00:00:00.000Z"),
  })
  expect(e.html).not.toContain("<script>")
  expect(e.html).toContain("&lt;script&gt;")
  expect(e.html).toContain("A&amp;B")
})

test("sistem e-postaları kullanıcı değerlerini HTML-escape eder", () => {
  const e = workshopApprovedEmail({ firstName: "<script>", workshopName: "A&B" })
  expect(e.html).not.toContain("<script>")
  expect(e.html).toContain("&lt;script&gt;")
  expect(e.html).toContain("A&amp;B")
})

test("trialExpiryWarningEmail: kalan gün > 0 → gün sayısı + /checkout CTA", () => {
  const trialEndsAt = new Date("2026-07-12T00:00:00.000Z")
  const e = trialExpiryWarningEmail({ ownerName: "Ali", workshopName: "Usta Oto", daysLeft: 3, trialEndsAt })
  expect(e.subject).toContain("3 iş günü")
  expect(e.html).toContain("Ali")
  expect(e.html).toContain("Usta Oto")
  expect(e.html).toContain("12.07.2026")
  expect(e.html).toContain("/checkout")
})

test("trialExpiryWarningEmail: daysLeft=0 → 'sona erdi' mesajı", () => {
  const trialEndsAt = new Date("2026-07-12T00:00:00.000Z")
  const e = trialExpiryWarningEmail({ ownerName: "Ali", workshopName: "Usta Oto", daysLeft: 0, trialEndsAt })
  expect(e.subject).toContain("sona erdi")
  expect(e.html).toContain("güvende")
})

test("trialExpiryWarningEmail: kullanıcı değerlerini HTML-escape eder", () => {
  const e = trialExpiryWarningEmail({
    ownerName: "<script>",
    workshopName: "A&B",
    daysLeft: 1,
    trialEndsAt: new Date("2026-07-12T00:00:00.000Z"),
  })
  expect(e.html).not.toContain("<script>")
  expect(e.html).toContain("&lt;script&gt;")
  expect(e.html).toContain("A&amp;B")
})

test("subscriptionExpiryWarningEmail: kalan gün > 0 → gün sayısı + 'Yenile' CTA", () => {
  const currentPeriodEnd = new Date("2026-07-12T00:00:00.000Z")
  const e = subscriptionExpiryWarningEmail({
    ownerName: "Ali",
    workshopName: "Usta Oto",
    daysLeft: 7,
    currentPeriodEnd,
    planTier: "pro",
  })
  expect(e.subject).toContain("7 gün")
  expect(e.html).toContain("Usta Oto")
  expect(e.html).toContain("12.07.2026")
  expect(e.html).toContain("Yenile")
  expect(e.html).toContain("/checkout")
})

test("subscriptionExpiryWarningEmail: daysLeft=0 → 'sona erdi' mesajı", () => {
  const e = subscriptionExpiryWarningEmail({
    ownerName: "Ali",
    workshopName: "Usta Oto",
    daysLeft: 0,
    currentPeriodEnd: new Date("2026-07-12T00:00:00.000Z"),
    planTier: "pro",
  })
  expect(e.subject).toContain("sona erdi")
})

test("paymentReceiptEmail: tutar/paket/referans + maskeli kart gösterir", () => {
  const e = paymentReceiptEmail({
    workshopName: "Usta Oto",
    planLabel: "Profesyonel",
    cycleLabel: "Aylık",
    amountMinor: 129900,
    maskedPan: "4022 29** **** 0129",
    periodEnd: new Date("2026-08-06T00:00:00.000Z"),
    reference: "REF-123",
  })
  expect(e.subject).toContain("alındı")
  expect(e.html).toContain("Usta Oto")
  expect(e.html).toContain("Profesyonel")
  expect(e.html).toContain("Aylık")
  expect(e.html).toContain("REF-123")
  expect(e.html).toContain("4022 29** **** 0129")
  expect(e.html).toContain("06.08.2026")
  expect(e.html).toContain("yasal fatura ayrıca düzenlenir")
})

test("paymentReceiptEmail: maskedPan yoksa kart satırı basılmaz", () => {
  const e = paymentReceiptEmail({
    workshopName: "Usta Oto",
    planLabel: "Profesyonel",
    cycleLabel: "Aylık",
    amountMinor: 129900,
    maskedPan: null,
    periodEnd: new Date("2026-08-06T00:00:00.000Z"),
    reference: "REF-123",
  })
  expect(e.html).not.toContain("<strong>Kart:</strong>")
})

test("passwordResetEmail embeds the reset url, name and mentions expiry", () => {
  const { subject, html } = passwordResetEmail({
    resetUrl: "https://bakimx.com/reset-password/TOKEN123",
    firstName: "Ali",
  })
  expect(subject.toLowerCase()).toContain("şifre")
  expect(html).toContain("https://bakimx.com/reset-password/TOKEN123")
  expect(html).toContain("Ali")
  expect(html).toContain("1 saat")
})

test("passwordResetEmail falls back to a generic greeting without a name", () => {
  const { html } = passwordResetEmail({ resetUrl: "https://bakimx.com/reset-password/X" })
  expect(html).toContain("Yetkili")
})

test("verifyEmailEmail: verifyUrl'i CTA olarak gömer, isim escape edilir, 7 iş günü deneme metni içerir", () => {
  const built = verifyEmailEmail({ verifyUrl: "https://app.bakimx.com/api/auth/verify-email?token=abc", firstName: "Ali<x>" })
  expect(built.subject).toContain("doğrula")
  expect(built.html).toContain("https://app.bakimx.com/api/auth/verify-email?token=abc")
  expect(built.html).toContain("7 iş günlük")
  expect(built.html).toContain("Kart bilgisi gerekmez")
  // XSS koruması: ham "<x>" HTML'de görünmez, escape'lenir.
  expect(built.html).not.toContain("Ali<x>")
  expect(built.html).toContain("Ali&lt;x&gt;")
})

test("verifyEmailEmail: firstName yoksa 'Yetkili' kullanılır", () => {
  const built = verifyEmailEmail({ verifyUrl: "https://x/y" })
  expect(built.html).toContain("Yetkili")
})

test("paymentReceiptEmail: ek özellik makbuzu ek özellik etiketlerini kullanır (#829)", () => {
  const base = {
    workshopName: "Usta Oto",
    planLabel: "Ek özellik: Şaseden parça",
    cycleLabel: "Aylık",
    amountMinor: 10000,
    maskedPan: null,
    periodEnd: new Date("2026-08-06T00:00:00.000Z"),
    reference: "REF-9",
  }
  const addon = paymentReceiptEmail({ ...base, isAddon: true })
  expect(addon.html).toContain("Ek özellik:</strong>")
  expect(addon.html).toContain("Geçerlilik bitişi")
  expect(addon.html).not.toContain("Yeni dönem bitişi")
  expect(addon.html).not.toContain("Paket:")
  const pkg = paymentReceiptEmail(base)
  expect(pkg.html).toContain("Paket:")
  expect(pkg.html).toContain("Yeni dönem bitişi")
})

test("addonCancellationClearedEmail: kalemi, tarihi ve plan bağlantısını içerir; HTML kaçırılır (#1194)", () => {
  const built = addonCancellationClearedEmail({
    workshopName: "Usta <Oto>",
    addonName: "Ek şube hakkı",
    quantity: 2,
    effectiveAt: new Date("2026-12-01T00:00:00.000Z"),
  })
  expect(built.subject).toBe("Ek özellik iptaliniz kaldırıldı")
  expect(built.html).toContain("Ek şube hakkı (2 adet)")
  expect(built.html).toContain("01.12.2026")
  expect(built.html).toContain("/settings/plans")
  expect(built.html).toContain("yenilenir")
  expect(built.html).toContain("Usta &lt;Oto&gt;")
  expect(built.html).not.toContain("Usta <Oto>")
})

test("memberEmailVerificationEmail: doğrulama bağlantısı CTA'da, atölye ve isim escape edilir, 7 gün geçerli (#1447)", () => {
  const built = memberEmailVerificationEmail({
    verifyUrl: "https://bakimx.com/confirm-email/tok123",
    firstName: "Ali<x>",
    workshopName: "Usta & <Oto>",
  })
  expect(built.subject).toBe("BakimX — e-posta adresinizi doğrulayın")
  expect(built.html).toContain('href="https://bakimx.com/confirm-email/tok123"')
  expect(built.html).toContain("E-postamı Doğrula")
  expect(built.html).toContain("<strong>7 gün</strong>")
  expect(built.html).toContain("adres hesaba bağlanmaz")
  expect(built.html).not.toContain("Ali<x>")
  expect(built.html).toContain("Merhaba Ali&lt;x&gt;,")
  expect(built.html).not.toContain("<Oto>")
  expect(built.html).toContain("Usta &amp; &lt;Oto&gt;")
})

test("memberEmailVerificationEmail: ad yoksa düz selamlama kullanılır", () => {
  const built = memberEmailVerificationEmail({ verifyUrl: "https://x/y", workshopName: "Usta Oto" })
  expect(built.html).toContain("Merhaba,")
})

test("memberEmailVerificationEmail: değişiklikte adresin değişeceği söylenir, kullanıcı adı cümlesi düşer (#1448)", () => {
  const built = memberEmailVerificationEmail({
    verifyUrl: "https://bakimx.com/confirm-email/tok123",
    workshopName: "Usta Oto",
    replacesEmail: true,
  })
  expect(built.html).toContain("BakimX hesabınızın e-posta adresini bu adresle değiştirmek istiyor")
  expect(built.html).toContain("eski adresiniz hesaptan çıkar")
  expect(built.html).not.toContain("Kullanıcı adınızla girişiniz aynen devam eder")
  expect(built.html).not.toContain("hesabınıza eklemek istiyor")
  expect(built.html).toContain('href="https://bakimx.com/confirm-email/tok123"')
})

test("memberEmailVerificationEmail: replacesEmail verilmezse çıktı ekleme diliyle aynı kalır", () => {
  const base = { verifyUrl: "https://x/y", firstName: "Ali", workshopName: "Usta Oto" }
  const plain = memberEmailVerificationEmail(base)
  expect(memberEmailVerificationEmail({ ...base, replacesEmail: false })).toEqual(plain)
  expect(plain.html).toContain("Kullanıcı adınızla girişiniz aynen devam eder")
})

test("memberEmailVerificationEmail: varsayılan iş yeri metni, self kullanıcının kendi isteği (#1449)", () => {
  const base = { verifyUrl: "https://bakimx.com/confirm-email/tok123", workshopName: "Usta & Oto" }
  const workshop = memberEmailVerificationEmail(base)
  expect(memberEmailVerificationEmail({ ...base, initiatedBy: "workshop" }).html).toBe(workshop.html)
  expect(workshop.html).toContain("bu e-posta adresini BakimX'teki kullanıcı hesabınıza eklemek istiyor")
  expect(workshop.html).toContain("bir BakimX iş yeri bu adresi ekip üyesi hesabına eklemek istediği için")

  const self = memberEmailVerificationEmail({ ...base, initiatedBy: "self" })
  expect(self.subject).toBe(workshop.subject)
  expect(self.html).toContain(
    "<strong>Usta &amp; Oto</strong> iş yerindeki BakimX kullanıcı hesabınıza bu e-posta adresini eklemek istediniz."
  )
  expect(self.html).toContain("bir BakimX kullanıcısı bu adresi kendi hesabına eklemek istediği için")
  expect(self.html).not.toContain("eklemek istiyor")
  expect(self.html).not.toContain("ekip üyesi hesabına")
  expect(self.html).toContain('href="https://bakimx.com/confirm-email/tok123"')
  expect(self.html).toContain("<strong>7 gün</strong>")
  expect(self.html).toContain("Bu talebi siz yapmadıysanız")
})

test("memberEmailVerificationEmail: 2×2 metin — ekleme/değiştirme × iş yeri/kendisi (#1448, #1449)", () => {
  const base = { verifyUrl: "https://bakimx.com/confirm-email/tok123", workshopName: "Usta Oto" }
  const cells = {
    addWorkshop: memberEmailVerificationEmail({ ...base }),
    addSelf: memberEmailVerificationEmail({ ...base, initiatedBy: "self" }),
    changeWorkshop: memberEmailVerificationEmail({ ...base, replacesEmail: true }),
    changeSelf: memberEmailVerificationEmail({ ...base, replacesEmail: true, initiatedBy: "self" }),
  }
  const intro = {
    addWorkshop: "bu e-posta adresini BakimX'teki kullanıcı hesabınıza eklemek istiyor.",
    addSelf: "iş yerindeki BakimX kullanıcı hesabınıza bu e-posta adresini eklemek istediniz.",
    changeWorkshop: "BakimX hesabınızın e-posta adresini bu adresle değiştirmek istiyor.",
    changeSelf: "iş yerindeki BakimX hesabınızın e-posta adresini bu adresle değiştirmek istediniz.",
  }
  for (const [cell, built] of Object.entries(cells) as [keyof typeof cells, (typeof cells)["addSelf"]][]) {
    expect(built.html).toContain(intro[cell])
    // Her hücre yalnız kendi giriş cümlesini taşır.
    for (const [other, text] of Object.entries(intro)) if (other !== cell) expect(built.html).not.toContain(text)
    expect(built.subject).toBe("BakimX — e-posta adresinizi doğrulayın")
    expect(built.html).toContain('href="https://bakimx.com/confirm-email/tok123"')
    expect(built.html).toContain("Bu talebi siz yapmadıysanız")
  }
  for (const built of [cells.changeWorkshop, cells.changeSelf]) {
    expect(built.html).toContain("eski adresiniz hesaptan çıkar")
    expect(built.html).not.toContain("Kullanıcı adınızla girişiniz aynen devam eder")
  }
  for (const built of [cells.addWorkshop, cells.addSelf]) {
    expect(built.html).toContain("Kullanıcı adınızla girişiniz aynen devam eder")
    expect(built.html).not.toContain("eski adresiniz hesaptan çıkar")
  }
  expect(cells.addWorkshop.html).toContain("bir BakimX iş yeri bu adresi ekip üyesi hesabına eklemek istediği için")
  expect(cells.addSelf.html).toContain("bir BakimX kullanıcısı bu adresi kendi hesabına eklemek istediği için")
  expect(cells.changeWorkshop.html).toContain("bir BakimX iş yeri bu adresi ekip üyesi hesabına bağlamak istediği için")
  expect(cells.changeSelf.html).toContain("bir BakimX kullanıcısı bu adresi kendi hesabına bağlamak istediği için")
})

test("memberEmailAddedBySupportEmail: üye, adres ve ekip bağlantısı; HTML kaçırılır (#1450)", () => {
  const built = memberEmailAddedBySupportEmail({
    workshopName: "Usta <Oto>",
    memberLabel: "Ali <b>Usta</b>",
    email: "ali@x.com",
  })
  expect(built.subject).toBe("Ekibinizdeki bir kullanıcıya e-posta eklendi")
  expect(built.html).toContain("ali@x.com")
  expect(built.html).toContain("/settings/team")
  expect(built.html).toContain("BakimX destek ekibi")
  expect(built.html).toContain("Usta &lt;Oto&gt;")
  expect(built.html).toContain("Ali &lt;b&gt;Usta&lt;/b&gt;")
  expect(built.html).not.toContain("<b>Usta</b>")
})

test("memberEmailSelfAddedOwnerNoticeEmail: konu, kaçırma, ekip bağlantısı, destek ekibi ifadesi yok (#1458)", () => {
  const built = memberEmailSelfAddedOwnerNoticeEmail({
    workshopName: "Usta <Oto>",
    memberLabel: "Ali <b>Usta</b>",
    email: "ali@x.com",
  })
  expect(built.subject).toBe("Ekibinizdeki bir kullanıcı hesabına e-posta ekledi")
  expect(built.html).toContain("kendi hesabına")
  expect(built.html).toContain("/settings/members-and-teams/members")
  expect(built.html).toContain("Usta &lt;Oto&gt;")
  expect(built.html).toContain("Ali &lt;b&gt;Usta&lt;/b&gt;")
  expect(built.html).not.toContain("<b>Usta</b>")
  expect(built.html).not.toContain("destek ekibi tarafından")
})

test("branchReopenedEmail: konu, kaçırılmış adlar ve plan bağlantısı (#1216)", () => {
  const built = branchReopenedEmail({ workshopName: "Usta <Oto>", branchName: "Şube <1>" })
  expect(built.subject).toBe("Şubeniz yeniden açıldı")
  expect(built.html).toContain("Usta &lt;Oto&gt;")
  expect(built.html).toContain("Şube &lt;1&gt;")
  expect(built.html).not.toContain("Usta <Oto>")
  expect(built.html).toContain("/settings/plans")
  expect(built.html).toContain("Bu şube, hesabınızdaki şube haklarından birini kullanır.")
})

test("memberEmailChangedNoticeEmail: değişiklik ve kaldırma dili, atölye escape edilir, CTA yok (#1448)", () => {
  const changed = memberEmailChangedNoticeEmail({ kind: "changed", workshopName: "Usta & <Oto>" })
  expect(changed.subject).toBe("BakimX — hesabınızın e-posta adresi değiştirildi")
  expect(changed.html).toContain("Usta &amp; &lt;Oto&gt;</strong> iş yerindeki")
  expect(changed.html).toContain("Bu adres artık hesabınıza bağlı değil.")
  expect(changed.html).toContain("iş yerinizin yöneticisiyle hemen iletişime geçin")
  expect(changed.html).not.toContain("href=")
  const removed = memberEmailChangedNoticeEmail({ kind: "removed", workshopName: "Usta Oto", firstName: "Ayşe" })
  expect(removed.subject).toBe("BakimX — e-posta adresiniz hesabınızdan kaldırıldı")
  expect(removed.html).toContain("Merhaba Ayşe,")
  expect(removed.html).toContain("bu e-posta adresi kaldırıldı")
})

test("memberEmailChangedNoticeEmail: destek başlatınca destek ekibi anılır, hey@bakimx.com'a yönlendirir; varsayılan değişmez (#1459)", () => {
  const tenant = memberEmailChangedNoticeEmail({ kind: "changed", workshopName: "Usta Oto" })
  expect(tenant.html).not.toContain("destek ekibi")
  expect(tenant.html).not.toContain("hey@bakimx.com adresinden bize ulaşın")
  expect(tenant.html).toBe(memberEmailChangedNoticeEmail({ kind: "changed", workshopName: "Usta Oto", initiatedBy: "tenant" }).html)
  const changed = memberEmailChangedNoticeEmail({ kind: "changed", workshopName: "Usta Oto", initiatedBy: "support" })
  expect(changed.html).toContain("BakimX destek ekibi tarafından değiştirildi")
  expect(changed.html).toContain("hey@bakimx.com adresinden bize ulaşın")
  expect(changed.html).not.toContain("yöneticisiyle")
  const removed = memberEmailChangedNoticeEmail({ kind: "removed", workshopName: "Usta Oto", initiatedBy: "support" })
  expect(removed.html).toContain("BakimX destek ekibi tarafından kaldırıldı")
  expect(removed.html).toContain("hey@bakimx.com adresinden bize ulaşın")
})

test("memberEmailUpdatedBySupportEmail: giriş cümlesi kullanıcı adına göre (#1459)", () => {
  const base = { kind: "changed" as const, workshopName: "W", memberLabel: "Ali", previousEmail: "a@x.com", email: "b@x.com" }
  expect(memberEmailUpdatedBySupportEmail({ ...base, hasUsername: true }).html).toContain("Kullanıcı adıyla giriş aynen devam eder.")
  const noName = memberEmailUpdatedBySupportEmail({ ...base, hasUsername: false }).html
  expect(noName).toContain("Kullanıcı bundan sonra yeni adresle giriş yapar.")
  expect(noName).not.toContain("Kullanıcı adıyla giriş aynen")
})

test("memberEmailUpdatedBySupportEmail: değiştirildi / kaldırıldı gövdeleri, kaçırma, bağlantı (#1459)", () => {
  const changed = memberEmailUpdatedBySupportEmail({
    kind: "changed",
    workshopName: "Usta <Oto>",
    memberLabel: "Ali <b>Usta</b>",
    previousEmail: "eski@x.com",
    email: "yeni@x.com",
  })
  expect(changed.subject).toBe("Ekibinizdeki bir kullanıcının e-postası değiştirildi")
  expect(changed.html).toContain("eski@x.com")
  expect(changed.html).toContain("yeni@x.com")
  expect(changed.html).toContain("Usta &lt;Oto&gt;")
  expect(changed.html).not.toContain("<b>Usta</b>")
  expect(changed.html).toContain("hey@bakimx.com")
  expect(changed.html).toContain("/settings/members-and-teams/members")

  const removed = memberEmailUpdatedBySupportEmail({
    kind: "removed",
    workshopName: "Usta Oto",
    memberLabel: "Ali",
    previousEmail: "eski@x.com",
  })
  expect(removed.subject).toBe("Ekibinizdeki bir kullanıcının e-postası kaldırıldı")
  expect(removed.html).toContain("Kullanıcı bundan sonra kullanıcı adıyla giriş yapar.")
  expect(removed.html).toContain("eski@x.com")
})
