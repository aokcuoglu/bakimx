import { expect, test } from "bun:test"
import { auditActionLabel, calendarSyncSubjectLabel, communicationActivityStatusLabel, communicationSubjectLabel, reminderJobLabel } from "./activity-labels"

test("iş yeri hareketleri makine anahtarları yerine kullanıcı diliyle görünür", () => {
  expect(auditActionLabel("order_item_added")).toBe("Araç kabulüne kalem eklendi")
  expect(auditActionLabel("admin_extra_seats_set")).toBe("Ek koltuk ayarlandı")
  expect(auditActionLabel("admin_addons_set")).toBe("Ek özellikler güncellendi")
  expect(auditActionLabel("admin_extra_vin_quota_set")).toBe("Ek katalog kotası ayarlandı")
  expect(auditActionLabel("admin_ocr_extra_scans_set")).toBe("Ek ruhsat okuma hakkı ayarlandı")
  expect(auditActionLabel("admin_addon_cancellation_cleared")).toBe("Bekleyen ek özellik iptali kaldırıldı")
  expect(auditActionLabel("workshop_acquisition_updated")).toBe("Edinim kaynağı güncellendi")
  expect(auditActionLabel("unmapped_action")).toBe("Sistem işlemi kaydedildi")
})

test("iletişim, hatırlatma ve takvim kayıtları kurumsal açıklamalara çevrilir", () => {
  expect(communicationSubjectLabel("email", "password_reset")).toBe("E-posta · Şifre Sıfırlama")
  expect(communicationSubjectLabel("email", "new_application_admin")).toBe("E-posta · Yeni İş Yeri Başvurusu")
  expect(communicationSubjectLabel("email", "stuck_txn_alert:txn-1")).toBe("E-posta · Takılı Ödeme İşlemi Uyarısı")
  expect(communicationActivityStatusLabel("sent")).toBe("Gönderildi")
  expect(communicationActivityStatusLabel("success")).toBe("Başarılı")
  expect(reminderJobLabel("maintenance_reminder")).toBe("Bakım hatırlatmaları işlendi")
  expect(calendarSyncSubjectLabel("appointment")).toBe("Randevu takvime aktarıldı")
})

test("üye e-postası doğrulama kayıtları Türkçe etiketlenir (#1447)", () => {
  expect(auditActionLabel("member_email_verification_sent")).toBe("E-posta doğrulama bağlantısı gönderildi")
  expect(auditActionLabel("member_email_verification_resent")).toBe("E-posta doğrulama bağlantısı yeniden gönderildi")
  expect(auditActionLabel("member_email_verification_cancelled")).toBe("E-posta doğrulaması iptal edildi")
  expect(auditActionLabel("member_email_verified")).toBe("Ekip üyesi e-posta adresini doğruladı")
  expect(communicationSubjectLabel("email", "member_email_verification")).toBe("E-posta · Üye E-posta Doğrulama")
})

test("üye e-postası değiştirme ve kaldırma kayıtları Türkçe etiketlenir (#1448)", () => {
  expect(auditActionLabel("member_email_change_requested")).toBe("Ekip üyesi için e-posta değişikliği istendi")
  expect(auditActionLabel("member_email_removed")).toBe("Ekip üyesinin e-postası kaldırıldı")
  expect(auditActionLabel("member_email_self_added_notice")).toBe("Kendi eklediği e-posta için sahip bildirimi gönderildi")
  expect(auditActionLabel("member_email_change_notice")).toBe("Üyenin eski e-posta adresine bildirim gönderildi")
  expect(communicationSubjectLabel("email", "member_email_change_notice")).toBe("E-posta · Üye E-posta Değişikliği Bildirimi")
})

test("self-servis şube kapatma denetim kaydı Türkçe etiketlenir (#1176)", () => {
  expect(auditActionLabel("branch_closed")).toBe("Şube kapatıldı")
  expect(auditActionLabel("branch_reopened")).toBe("Şube yeniden açıldı")
  expect(auditActionLabel("branch_data_exported")).toBe("Şube verisi dışa aktarıldı")
})

test("yönetim konsolundan e-posta ekleme denetim kaydı Türkçe etiketlenir (#1450)", () => {
  expect(auditActionLabel("workshop_user_email_added")).toBe("Kullanıcıya e-posta eklendi (yönetim konsolu)")
  expect(auditActionLabel("workshop_user_email_notice")).toBe("Kullanıcı e-postası sahip bildirimi gönderildi")
  expect(auditActionLabel("workshop_user_email_changed")).toBe("Kullanıcının e-postası değiştirildi (yönetim konsolu)")
  expect(auditActionLabel("workshop_user_email_removed")).toBe("Kullanıcının e-postası kaldırıldı (yönetim konsolu)")
  expect(communicationSubjectLabel("email", "member_email_added_by_support")).toBe("E-posta · Kullanıcıya E-posta Eklendi")
})
