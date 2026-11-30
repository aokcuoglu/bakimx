import { expect, test } from "bun:test"
import { auditMetadataSummary, formatAuditFieldLabel, parseAuditMetadata } from "./audit-metadata"

test("before ve after nesnelerini alan bazında karşılaştırır", () => {
  const metadata = parseAuditMetadata(JSON.stringify({
    before: { acquisitionSource: "field_visit", acquisitionAdvisorId: null },
    after: { acquisitionSource: "instagram", acquisitionAdvisorId: "advisor-1" },
  }))

  expect(metadata.changes).toEqual([
    {
      key: "acquisitionSource",
      label: "Edinim kaynağı",
      before: "Saha ziyareti",
      after: "Instagram",
      changed: true,
    },
    {
      key: "acquisitionAdvisorId",
      label: "Satış temsilcisi",
      before: "—",
      after: "advisor-1",
      changed: true,
    },
  ])
  expect(auditMetadataSummary(metadata)).toBe("2 değişiklik · Ayrıntıları görüntüle")
})

test("eşit before ve after değerlerini karşılaştırma olarak korur", () => {
  const metadata = parseAuditMetadata(JSON.stringify({ before: { enabled: true }, after: { enabled: true } }))

  expect(metadata.changes[0]).toMatchObject({ before: "Evet", after: "Evet", changed: false })
  expect(auditMetadataSummary(metadata)).toBe("1 alan karşılaştırıldı · Ayrıntıları görüntüle")
})

test("beforeBps ve afterBps gibi eşlenmiş alanları destekler", () => {
  const metadata = parseAuditMetadata(JSON.stringify({ beforeBps: 100, afterBps: 250, reason: "kampanya" }))

  expect(metadata.changes).toEqual([
    { key: "bps", label: "Bps", before: "100", after: "250", changed: true },
  ])
  expect(metadata.details).toEqual([
    { key: "reason", label: "Reason", value: "kampanya" },
  ])
})

test("before ve after içermeyen metadata ayrıntı listesine dönüşür", () => {
  const metadata = parseAuditMetadata(JSON.stringify({ featureKey: "ocrIntake", enabled: false }))

  expect(metadata.changes).toHaveLength(0)
  expect(metadata.details).toEqual([
    { key: "featureKey", label: "Özellik", value: "ocrIntake" },
    { key: "enabled", label: "Etkin", value: "Hayır" },
  ])
})

test("geçersiz JSON ham kayıt olarak korunur", () => {
  expect(parseAuditMetadata("{bozuk")).toEqual({ changes: [], details: [], raw: "{bozuk" })
  expect(formatAuditFieldLabel("profile.displayName")).toBe("Profile · Display Name")
})

test("admin_addons_set listeleri anahtar yerine okunur ek özellik adıyla görünür (#827)", () => {
  const metadata = parseAuditMetadata(
    JSON.stringify({ before: [], after: ["vinLookup", "multiBranch"], added: ["vinLookup", "multiBranch"], removed: [] }),
  )
  expect(metadata.changes[0]).toMatchObject({ before: "Yok", after: "Şaseden parça, Çoklu şube" })
  expect(metadata.details.find((detail) => detail.key === "added")?.value).toBe("Şaseden parça, Çoklu şube")
  expect(metadata.details.find((detail) => detail.key === "removed")?.value).toBe("Yok")
})

test("abonelik durumu ham değer yerine okunur Türkçe etiketle görünür (#955)", () => {
  const parsed = parseAuditMetadata(JSON.stringify({ status: "active", previousStatus: "past_due" }))
  const byKey = Object.fromEntries(parsed.details.map((d) => [d.key, d.value]))
  expect(byKey.status).toBe("Aktif")
  expect(byKey.previousStatus).toBe("Ödeme gecikti")
})

test("bekleyen iptal kaldırma kaydı okunur ad, durum ve tarihle görünür (#1174)", () => {
  const parsed = parseAuditMetadata(
    JSON.stringify({
      key: "multiBranch",
      state: "due",
      due: true,
      periodExtended: false,
      effectiveQuantity: 2,
      currentPeriodEnd: "2026-12-31T21:00:00.000Z",
      requestedByUserId: "u1",
      targetWorkshopId: "w1",
    }),
  )
  const byKey = Object.fromEntries(parsed.details.map((d) => [d.key, d]))
  expect(byKey.key).toMatchObject({ label: "Ek özellik", value: "Ek şube hakkı" })
  expect(byKey.state).toMatchObject({ label: "İptal durumu", value: "Vadesi geçti, uygulanmamıştı" })
  expect(byKey.due).toMatchObject({ label: "Vadesi geçmişti", value: "Evet" })
  expect(byKey.periodExtended.label).toBe("Dönem yenilenmişti")
  expect(byKey.effectiveQuantity.label).toBe("Kapanacak adet")
  expect(byKey.currentPeriodEnd.label).toBe("Dönem sonu")
  expect(byKey.currentPeriodEnd.value).toContain("2027")
  expect(byKey.requestedByUserId.label).toBe("İsteyen kullanıcı")
  expect(byKey.targetWorkshopId.label).toBe("İşlem yapılan iş yeri")
})
