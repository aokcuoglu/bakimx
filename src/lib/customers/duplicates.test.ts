import { describe, expect, test } from "bun:test"
import {
  defaultPrimaryId,
  groupDuplicateCustomers,
  listDuplicateCandidates,
  strongClusterIds,
  type DuplicateCandidateRow,
} from "./duplicates"

let seq = 0
function row(partial: Partial<DuplicateCandidateRow> & { id: string }): DuplicateCandidateRow {
  seq += 1
  return {
    type: "individual",
    firstName: null,
    lastName: null,
    fullName: null,
    companyName: null,
    phone: null,
    taxNumber: null,
    createdAt: new Date(Date.UTC(2026, 0, seq)),
    ...partial,
  }
}

const ids = (groups: ReturnType<typeof groupDuplicateCustomers>) =>
  groups.map((g) => g.members.map((m) => m.row.id).sort())

describe("groupDuplicateCustomers (#1237)", () => {
  test("aynı telefon (biçim farkı dahil) tek grup", () => {
    const groups = groupDuplicateCustomers([
      row({ id: "a", fullName: "Birinci Kişi", phone: "5321234567" }),
      row({ id: "b", fullName: "İkinci Kişi", phone: "0532 123 45 67" }),
      row({ id: "c", fullName: "Üçüncü Kişi", phone: "5329999999" }),
    ])
    expect(ids(groups)).toEqual([["a", "b"]])
    expect(groups[0].reasons).toEqual(["phone"])
    expect(groups[0].members.every((m) => m.matchedBy.includes("phone"))).toBe(true)
  })

  test("aynı vergi no tek grup", () => {
    const groups = groupDuplicateCustomers([
      row({ id: "a", type: "corporate", companyName: "ABC OTO", phone: "5320000001", taxNumber: "1234567890" }),
      row({ id: "b", type: "corporate", companyName: "XYZ LOJİSTİK", phone: "5320000002", taxNumber: "123 456 7890" }),
    ])
    expect(ids(groups)).toEqual([["a", "b"]])
    expect(groups[0].reasons).toEqual(["taxNumber"])
  })

  test("boşluk ve Türkçe harf duyarsız ad eşleşmesi", () => {
    const groups = groupDuplicateCustomers([
      row({ id: "a", type: "corporate", companyName: "ABC OTO", phone: "5320000001" }),
      row({ id: "b", type: "corporate", companyName: "abcoto", phone: "5320000002" }),
      row({ id: "c", firstName: "Abc", lastName: "Oto.", phone: "5320000003" }),
      row({ id: "d", fullName: "IŞIK TİCARET", phone: "5320000004" }),
      row({ id: "e", fullName: "isik ticaret", phone: "5320000005" }),
    ])
    expect(ids(groups).sort()).toEqual([["a", "b", "c"], ["d", "e"]])
    expect(groups[0].reasons).toEqual(["name"])
  })

  test("geçişli birleşim: A–B telefon, B–C ad → tek grup", () => {
    const groups = groupDuplicateCustomers([
      row({ id: "a", fullName: "Birinci Kişi", phone: "5321111111" }),
      row({ id: "b", type: "corporate", companyName: "ABC OTO", phone: "5321111111" }),
      row({ id: "c", type: "corporate", companyName: "ABC Oto", phone: "5322222222" }),
    ])
    expect(ids(groups)).toEqual([["a", "b", "c"]])
    expect(groups[0].reasons).toEqual(["phone", "name"])
    const byId = new Map(groups[0].members.map((m) => [m.row.id, m.matchedBy]))
    expect(byId.get("a")).toEqual(["phone"])
    expect(byId.get("b")).toEqual(["phone", "name"])
    expect(byId.get("c")).toEqual(["name"])
  })

  test("tekil kayıtlar ve boş anahtarlar gruplanmaz", () => {
    const groups = groupDuplicateCustomers([
      row({ id: "a", firstName: "Al", phone: "", taxNumber: "" }),
      row({ id: "b", firstName: "Al", phone: "", taxNumber: null }),
      row({ id: "c", fullName: "Tek Başına", phone: "5323333333" }),
    ])
    expect(groups).toEqual([])
  })

  test("yer tutucu numaralar gruplamaz", () => {
    const groups = groupDuplicateCustomers([
      row({ id: "a", fullName: "Birinci Kişi", phone: "5555555555", taxNumber: "0000000000" }),
      row({ id: "b", fullName: "İkinci Kişi", phone: "5555555555", taxNumber: "0000000000" }),
    ])
    expect(groups).toEqual([])
  })

  test("büyük grup önce gelir", () => {
    const groups = groupDuplicateCustomers([
      row({ id: "a", fullName: "Birinci Kişi", phone: "5321111111" }),
      row({ id: "b", fullName: "İkinci Kişi", phone: "5321111111" }),
      row({ id: "c", fullName: "Üçüncü Kişi", phone: "5322222222" }),
      row({ id: "d", fullName: "Dördüncü Kişi", phone: "5322222222" }),
      row({ id: "e", fullName: "Beşinci Kişi", phone: "5322222222" }),
    ])
    expect(groups.map((g) => g.members.length)).toEqual([3, 2])
  })
})

describe("listDuplicateCandidates", () => {
  test("atölye kapsamlı sorgular; varsayılan ana kayıt en çok ilişkili, eşitlikte en eski", async () => {
    const rows = [
      row({ id: "old", fullName: "Birinci Kişi", phone: "5321111111" }),
      row({ id: "rich", fullName: "İkinci Kişi", phone: "5321111111" }),
      row({ id: "new", fullName: "Üçüncü Kişi", phone: "5321111111" }),
    ]
    const counts: Record<string, number> = { old: 1, rich: 4, new: 1 }
    const wheres: unknown[] = []
    const db = {
      customer: {
        findMany: async (args: { where: unknown; select: { _count?: unknown } }) => {
          wheres.push(args.where)
          if (args.select._count) {
            return rows.map((r) => ({
              id: r.id,
              _count: { vehicles: counts[r.id], intakes: 0, quotes: 0, appointments: 0, reminders: 0, collections: 0 },
            }))
          }
          return rows
        },
      },
    } as unknown as Parameters<typeof listDuplicateCandidates>[0]

    const groups = await listDuplicateCandidates(db, "ws-1")
    expect(groups).toHaveLength(1)
    expect(groups[0].members.map((m) => m.id)).toEqual(["rich", "old", "new"])
    expect(groups[0].members[0].vehicles).toBe(4)
    for (const where of wheres) expect(where).toMatchObject({ workshopId: "ws-1" })
  })
})

describe("varsayılan ana kayıt ve ön seçim", () => {
  // a–b aynı telefon, b–c aynı vergi no, c–d yalnız ad, e yalnız ad (d ile).
  const members = [
    { id: "d", strongKeys: [] },
    { id: "a", strongKeys: ["p:5321111111"] },
    { id: "b", strongKeys: ["p:5321111111", "t:1234567890"] },
    { id: "c", strongKeys: ["t:1234567890"] },
    { id: "x", strongKeys: ["p:5329999999"] },
    { id: "y", strongKeys: ["p:5329999999"] },
  ]

  test("ana kayıt güçlü eşleşmesi olan ilk üye; yoksa ilk üye", () => {
    expect(defaultPrimaryId(members)).toBe("a")
    expect(defaultPrimaryId([{ id: "n1", strongKeys: [] }, { id: "n2", strongKeys: [] }])).toBe("n1")
  })

  test("yalnız güçlü bağ zinciriyle ana kayda bağlananlar seçilir", () => {
    expect([...strongClusterIds(members, "a")].sort()).toEqual(["a", "b", "c"])
    expect([...strongClusterIds(members, "c")].sort()).toEqual(["a", "b", "c"])
    expect([...strongClusterIds(members, "x")].sort()).toEqual(["x", "y"])
    // Yalnız ada göre gelen ana kayıt yalnız kendisini seçer.
    expect([...strongClusterIds(members, "d")]).toEqual(["d"])
  })

  test("gruplama güçlü anahtarları üyeye yazar; ad bağı yazılmaz", () => {
    const groups = groupDuplicateCustomers([
      row({ id: "a", fullName: "Birinci Kişi", phone: "5321111111" }),
      row({ id: "b", type: "corporate", companyName: "ABC OTO", phone: "5321111111" }),
      row({ id: "c", type: "corporate", companyName: "ABC Oto", phone: "5322222222" }),
    ])
    const byId = new Map(groups[0].members.map((m) => [m.row.id, m.strongKeys]))
    expect(byId.get("a")).toEqual(["p:5321111111"])
    expect(byId.get("b")).toEqual(["p:5321111111"])
    expect(byId.get("c")).toEqual([])
  })
})
