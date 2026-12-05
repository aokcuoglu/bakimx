import { expect, test } from "bun:test"
import { formatTrDateTime } from "@/lib/format-date"
import { auditMetadataSummary, collectAuditMetadataRefs, formatAuditFieldLabel, parseAuditMetadata } from "./audit-metadata"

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

test("ek şube iptali adet değişimi ham JSON yerine '3 → 1' görünür (#1174)", () => {
  const parsed = parseAuditMetadata(
    JSON.stringify({ before: 3, after: 1, paidBranchSlotsRemoved: 2, used: 1, branchSlotCancellation: { before: 3, after: 1 } }),
  )
  const byKey = Object.fromEntries(parsed.details.map((d) => [d.key, d]))
  expect(byKey.branchSlotCancellation).toMatchObject({ label: "Bekleyen ek şube iptali", value: "3 → 1" })
  expect(byKey.paidBranchSlotsRemoved.label).toBe("Kaldırılan ücretli ek şube hakkı")
  expect(byKey.used.label).toBe("Kullanılan ek şube")
})

test("cancellationsPruned okunur ad, adet değişimi/kaldırıldı ve tarihle görünür (#1174)", () => {
  const effectiveAt = "2026-12-31T21:00:00.000Z"
  const parsed = parseAuditMetadata(
    JSON.stringify({
      before: ["vinLookup", "partsCatalog", "multiBranch"],
      after: ["multiBranch"],
      paidAddonsRemoved: ["vinLookup"],
      workshopIds: ["w1", "w2"],
      cancellationsPruned: {
        dropped: [
          { key: "vinLookup", quantity: 1, effectiveAt, requestedAt: effectiveAt, requestedByUserId: "u1" },
        ],
        branchSlotCancellation: { before: 3, after: 1 },
      },
    }),
  )
  const byKey = Object.fromEntries(parsed.details.map((d) => [d.key, d]))
  expect(byKey.cancellationsPruned.label).toBe("Temizlenen bekleyen iptaller")
  expect(byKey.cancellationsPruned.value).toBe(
    `Şaseden parça: kaldırıldı (kapanış ${formatTrDateTime(effectiveAt)})\nEk şube hakkı: 3 → 1 adet`,
  )
  expect(byKey.cancellationsPruned.value).not.toContain("{")
  expect(byKey.paidAddonsRemoved.label).toBe("Ücretten çıkan ek özellikler")
  expect(byKey.workshopIds.label).toBe("Etkilenen iş yerleri")
})

test("cancellationsPruned: silinen ek şube girdisi tek satırda adet → kaldırıldı (#1174)", () => {
  const effectiveAt = "2026-12-31T21:00:00.000Z"
  const parsed = parseAuditMetadata(
    JSON.stringify({
      cancellationsPruned: {
        dropped: [{ key: "multiBranch", quantity: 2, effectiveAt, requestedAt: effectiveAt, requestedByUserId: null }],
        branchSlotCancellation: { before: 2, after: 0 },
      },
    }),
  )
  expect(parsed.details[0].value).toBe(`Ek şube hakkı: 2 adet → kaldırıldı (kapanış ${formatTrDateTime(effectiveAt)})`)
})

const NAMES = {
  users: { "user-aaaa-1111": "Ayşe Yılmaz" },
  workshops: { "ws-bbbb-22222": "Usta Oto" },
}

test("collectAuditMetadataRefs bilinen kimlik alanlarını toplar (iç içe ve dizi dahil, tekilleştirilmiş)", () => {
  const refs = collectAuditMetadataRefs(
    JSON.stringify({
      requestedByUserId: "u1",
      targetWorkshopId: "w1",
      workshopIds: ["w1", "w2"],
      deactivatedUserIds: ["u2", "u1"],
      nested: { accountWorkshopId: "w3", actorUserId: "u3" },
      unrelated: "u9",
    }),
  )
  expect(refs.userIds.sort()).toEqual(["u1", "u2", "u3"])
  expect(refs.workshopIds.sort()).toEqual(["w1", "w2", "w3"])
})

test("collectAuditMetadataRefs boş ve bozuk metadata'da boş döner", () => {
  expect(collectAuditMetadataRefs(null)).toEqual({ userIds: [], workshopIds: [], advisorIds: [] })
  expect(collectAuditMetadataRefs("{bozuk")).toEqual({ userIds: [], workshopIds: [], advisorIds: [] })
})

test("kimlikler adla çözülür: 'Ad (kısa kimlik)'; bilinmeyen kimlik ham kalır", () => {
  const json = JSON.stringify({
    requestedByUserId: "user-aaaa-1111",
    targetWorkshopId: "ws-bbbb-22222",
    workshopIds: ["ws-bbbb-22222", "ws-unknown"],
    targetUserId: "user-unknown",
  })
  const byKey = Object.fromEntries(parseAuditMetadata(json, NAMES).details.map((d) => [d.key, d]))
  expect(byKey.requestedByUserId.value).toBe("Ayşe Yılmaz (user-aaa)")
  expect(byKey.targetWorkshopId.value).toBe("Usta Oto (ws-bbbb-)")
  expect(byKey.workshopIds.value).toBe("Usta Oto (ws-bbbb-)\nws-unknown")
  expect(byKey.targetUserId.value).toBe("user-unknown")
})

test("sözlük verilmezse kimlikler eskisi gibi ham görünür", () => {
  const byKey = Object.fromEntries(
    parseAuditMetadata(JSON.stringify({ requestedByUserId: "user-aaaa-1111", workshopIds: ["w1"] })).details.map((d) => [d.key, d]),
  )
  expect(byKey.requestedByUserId.value).toBe("user-aaaa-1111")
  expect(byKey.workshopIds.value).toBe(JSON.stringify(["w1"], null, 2))
})

test("before/after içindeki kimlikler de çözülür", () => {
  const m = parseAuditMetadata(
    JSON.stringify({ before: { assignedToUserId: null }, after: { assignedToUserId: "user-aaaa-1111" } }),
    NAMES,
  )
  expect(m.changes[0]).toMatchObject({ before: "—", after: "Ayşe Yılmaz (user-aaa)", changed: true })
})

test("acquisitionAdvisorId (before/after) temsilci adıyla çözülür; çözülemeyen ham kalır (#1213)", () => {
  const json = JSON.stringify({
    before: { acquisitionAdvisorId: null },
    after: { acquisitionSource: "sales_advisor", acquisitionAdvisorId: "advisor-aaaa-1111" },
  })
  expect(collectAuditMetadataRefs(json).advisorIds).toEqual(["advisor-aaaa-1111"])
  const named = parseAuditMetadata(json, {
    users: {},
    workshops: {},
    advisors: { "advisor-aaaa-1111": "Ayşe Demir" },
  })
  expect(named.changes.find((c) => c.key === "acquisitionAdvisorId")).toMatchObject({
    before: "—",
    after: "Ayşe Demir (advisor-)",
    changed: true,
  })
  const unresolved = parseAuditMetadata(json, { users: {}, workshops: {}, advisors: {} })
  expect(unresolved.changes.find((c) => c.key === "acquisitionAdvisorId")?.after).toBe("advisor-aaaa-1111")
})

test("e-posta değişikliği kaydında önceki adres Türkçe etiketle görünür (#1448)", () => {
  const metadata = parseAuditMetadata(
    JSON.stringify({ previousEmail: "eski@ornek.com", email: "yeni@ornek.com", username: "ali" }),
  )
  expect(metadata.details).toEqual([
    { key: "previousEmail", label: "Önceki e-posta", value: "eski@ornek.com" },
    { key: "email", label: "E-posta", value: "yeni@ornek.com" },
    { key: "username", label: "Kullanıcı adı", value: "ali" },
  ])
})

test("eski adrese bildirim kaydı tür ve sonuçla Türkçe görünür (#1448)", () => {
  const metadata = parseAuditMetadata(JSON.stringify({ kind: "removed", sent: false }))
  expect(metadata.details).toEqual([
    { key: "kind", label: "Tür", value: "E-posta kaldırıldı" },
    { key: "sent", label: "Gönderilen", value: "Hayır" },
  ])
  expect(parseAuditMetadata(JSON.stringify({ kind: "changed" })).details[0].value).toBe("E-posta değiştirildi")
  expect(parseAuditMetadata(JSON.stringify({ kind: "added" })).details[0].value).toBe("E-posta eklendi")
})
