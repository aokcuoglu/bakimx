import type { Prisma } from "@prisma/client"
import { normalizePhone } from "@/lib/format"
import { normalizeCustomerNameKey } from "./name-key"

/**
 * Olası mükerrer müşteri grupları (#1237).
 *
 * Aynı telefon, aynı vergi no ya da aynı ad anahtarı (`normalizeCustomerNameKey`)
 * taşıyan kayıtlar birleşim-bul (union-find) ile gruplanır; bağ geçişlidir
 * (A–B aynı telefon, B–C aynı ad → A, B, C tek grup). Gruplama otomatik
 * birleştirme yapmaz; atölye grubu görür ve ana kaydı kendisi seçer.
 */

export type DuplicateReason = "phone" | "taxNumber" | "name"

export type DuplicateCandidateRow = {
  id: string
  type: string | null
  firstName: string | null
  lastName: string | null
  fullName: string | null
  companyName: string | null
  phone: string | null
  taxNumber: string | null
  createdAt: Date
}

export type DuplicateGroup<Row extends DuplicateCandidateRow = DuplicateCandidateRow> = {
  /** Grubu kuran bağ türleri. */
  reasons: DuplicateReason[]
  members: Array<{
    row: Row
    /** Bu kaydın gruptaki başka bir kayıtla paylaştığı bağ türleri. */
    matchedBy: DuplicateReason[]
  }>
}

const REASON_ORDER: DuplicateReason[] = ["phone", "taxNumber", "name"]

/** Kayıt yer tutucusu gibi duran numaralar (0000000000, 5555555555) herkesi tek gruba toplamasın. */
function isMeaningfulNumber(digits: string): boolean {
  return digits.length >= 10 && !/^(\d)\1+$/.test(digits)
}

function nameOf(row: DuplicateCandidateRow): string {
  if (row.type === "corporate") return row.companyName || ""
  const full = (row.fullName || "").trim()
  if (full) return full
  return [row.firstName, row.lastName].filter(Boolean).join(" ")
}

function keysOf(row: DuplicateCandidateRow): Array<[DuplicateReason, string]> {
  const keys: Array<[DuplicateReason, string]> = []
  const phone = normalizePhone(row.phone || "")
  if (isMeaningfulNumber(phone)) keys.push(["phone", `p:${phone}`])
  const tax = (row.taxNumber || "").replace(/\D/g, "")
  if (isMeaningfulNumber(tax)) keys.push(["taxNumber", `t:${tax}`])
  const name = normalizeCustomerNameKey(nameOf(row))
  if (name) keys.push(["name", `n:${name}`])
  return keys
}

export function groupDuplicateCustomers<Row extends DuplicateCandidateRow>(rows: readonly Row[]): DuplicateGroup<Row>[] {
  const parent = rows.map((_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[rb] = ra
  }

  // Anahtar → o anahtarı taşıyan satır indeksleri.
  const byKey = new Map<string, { reason: DuplicateReason; indexes: number[] }>()
  rows.forEach((row, i) => {
    for (const [reason, key] of keysOf(row)) {
      const bucket = byKey.get(key)
      if (bucket) bucket.indexes.push(i)
      else byKey.set(key, { reason, indexes: [i] })
    }
  })

  const matched = rows.map(() => new Set<DuplicateReason>())
  for (const { reason, indexes } of byKey.values()) {
    if (indexes.length < 2) continue
    for (const i of indexes) {
      union(indexes[0], i)
      matched[i].add(reason)
    }
  }

  const groups = new Map<number, number[]>()
  rows.forEach((_, i) => {
    if (matched[i].size === 0) return
    const root = find(i)
    const list = groups.get(root)
    if (list) list.push(i)
    else groups.set(root, [i])
  })

  const result: DuplicateGroup<Row>[] = []
  for (const indexes of groups.values()) {
    if (indexes.length < 2) continue
    const reasons = new Set<DuplicateReason>()
    for (const i of indexes) for (const r of matched[i]) reasons.add(r)
    result.push({
      reasons: REASON_ORDER.filter((r) => reasons.has(r)),
      members: indexes.map((i) => ({ row: rows[i], matchedBy: REASON_ORDER.filter((r) => matched[i].has(r)) })),
    })
  }
  return result.sort((a, b) => b.members.length - a.members.length)
}

export type DuplicateMemberView = {
  id: string
  label: string
  phone: string
  taxNumber: string | null
  createdAt: string
  vehicles: number
  intakes: number
  matchedBy: DuplicateReason[]
}

export type DuplicateGroupView = {
  key: string
  reasons: DuplicateReason[]
  /** Varsayılan ana kayıt önde: en çok ilişkili kayıt, eşitlikte en eski. */
  members: DuplicateMemberView[]
}

type DuplicatesDatabase = {
  customer: Pick<Prisma.TransactionClient["customer"], "findMany">
}

/**
 * Atölyenin olası mükerrer grupları. Gruplama bellekte yapılır: tek atölyenin
 * müşteri sayısı (binler) için iki ince sorgu yeterli. On binlerce kayıtlı bir
 * atölyede anahtarlar DB tarafında (ör. `GROUP BY` normalize telefon) üretilmeli.
 */
export async function listDuplicateCandidates(db: DuplicatesDatabase, workshopId: string): Promise<DuplicateGroupView[]> {
  const rows = await db.customer.findMany({
    where: { workshopId },
    select: {
      id: true,
      type: true,
      firstName: true,
      lastName: true,
      fullName: true,
      companyName: true,
      phone: true,
      taxNumber: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  })
  const groups = groupDuplicateCustomers(rows)
  if (groups.length === 0) return []

  const ids = groups.flatMap((g) => g.members.map((m) => m.row.id))
  const counts = await db.customer.findMany({
    where: { workshopId, id: { in: ids } },
    select: { id: true, _count: { select: { vehicles: true, intakes: true, quotes: true, appointments: true, reminders: true, collections: true } } },
  })
  const countById = new Map(counts.map((c) => [c.id, c._count]))

  return groups.map((group) => {
    const members = group.members.map(({ row, matchedBy }) => {
      const c = countById.get(row.id)
      return {
        view: {
          id: row.id,
          label: nameOf(row).trim() || (row.type === "corporate" ? "Kurumsal Müşteri" : "Müşteri"),
          phone: row.phone || "",
          taxNumber: row.taxNumber,
          createdAt: row.createdAt.toISOString(),
          vehicles: c?.vehicles ?? 0,
          intakes: c?.intakes ?? 0,
          matchedBy,
        },
        related: c ? c.vehicles + c.intakes + c.quotes + c.appointments + c.reminders + c.collections : 0,
        createdAt: row.createdAt.getTime(),
      }
    })
    members.sort((a, b) => b.related - a.related || a.createdAt - b.createdAt)
    return {
      key: members.map((m) => m.view.id).sort().join(":"),
      reasons: group.reasons,
      members: members.map((m) => m.view),
    }
  })
}
