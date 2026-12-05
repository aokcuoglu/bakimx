import { expect, test } from "bun:test"
import { communicationTemplateLabel } from "./template-labels"

test("müşteri şablonları Türkçe etikete çevrilir", () => {
  expect(communicationTemplateLabel("appointment_reminder")).toBe("Randevu Hatırlatması")
  expect(communicationTemplateLabel("work_order_completed")).toBe("Araç Kabul Tamamlandı")
})

test("hesap e-postaları ham anahtar yerine Türkçe görünür (issue #194)", () => {
  expect(communicationTemplateLabel("welcome_trial")).toBe("Hoş Geldiniz")
  expect(communicationTemplateLabel("verify_email")).toBe("E-posta Doğrulama")
  expect(communicationTemplateLabel("password_reset")).toBe("Şifre Sıfırlama")
})

test("dedup soneki taşıyan anahtarlar önekten çözülür, sonek gösterilmez", () => {
  expect(communicationTemplateLabel("payment_receipt:ORD-42")).toBe("Ödeme Makbuzu")
  expect(communicationTemplateLabel("trial_expiry_t3:2026-08-04")).toBe("Deneme Süresi Hatırlatması")
  expect(communicationTemplateLabel("sub_expiry_t7:2026-09-01")).toBe("Abonelik Hatırlatması")
})

test("boş anahtar tire, tanınmayan anahtar ham hâliyle döner", () => {
  expect(communicationTemplateLabel(null)).toBe("-")
  expect(communicationTemplateLabel("")).toBe("-")
  expect(communicationTemplateLabel("brand_new_key")).toBe("brand_new_key")
})

test("ek özellik iptali kaldırıldı e-postası Türkçe etiketlenir (#1194)", () => {
  expect(communicationTemplateLabel("addon_cancellation_cleared")).toBe("Ek Özellik İptali Kaldırıldı")
  expect(communicationTemplateLabel("branch_reopened")).toBe("Şube Yeniden Açıldı")
})

test("destekten üyeye e-posta eklendi bildirimi Türkçe etiketlenir (#1450)", () => {
  expect(communicationTemplateLabel("member_email_added_by_support")).toBe("Kullanıcıya E-posta Eklendi")
  expect(communicationTemplateLabel("member_email_changed_by_support")).toBe("Kullanıcının E-postası Değiştirildi")
  expect(communicationTemplateLabel("member_email_removed_by_support")).toBe("Kullanıcının E-postası Kaldırıldı")
})

test("üyenin eski adresine giden değişiklik bildirimi Türkçe etiketlenir (#1448)", () => {
  expect(communicationTemplateLabel("member_email_self_added")).toBe("Üye Kendi E-postasını Ekledi")
  expect(communicationTemplateLabel("member_email_change_notice")).toBe("Üye E-posta Değişikliği Bildirimi")
})
