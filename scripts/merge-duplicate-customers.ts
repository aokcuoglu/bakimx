import { existsSync } from "node:fs"
import path from "node:path"
import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"
import {
  MERGE_FIELD_LABELS,
  RELATION_COUNT_SELECT,
  getCustomerMergePreview,
  mergeCustomers,
} from "@/lib/customers/merge"

// Prisma 7 + tsx don't auto-load .env files (mirrors prisma.config.ts / seed.ts).
if (typeof process.loadEnvFile === "function") {
  for (const envFile of [".env.local", ".env"]) {
    const envPath = path.join(__dirname, "..", envFile)
    if (existsSync(envPath)) process.loadEnvFile(envPath)
  }
}

/**
 * Merge duplicate customers so a phone belongs to a single customer per
 * workshop (optional cleanup — see scripts/find-duplicate-phones.ts).
 * Duplicate phones are allowed; this is for workshops that want to collapse
 * accidental double records.
 *
 * All merging goes through src/lib/customers/merge.ts (single source since
 * #1237: linked-model list, empty-field backfill, `customer_merged` AuditLog
 * snapshot without the TC no). This script only picks the groups and the
 * survivor. Each merge is one transaction scoped to the survivor's workshop;
 * members of a group share workshop + phone, so a merge never crosses tenants.
 *
 * The AuditLog actor is null (system / script): there is no session user here
 * and no identity is invented.
 *
 * DEFAULT IS DRY-RUN. Nothing is written without --apply.
 *
 * Usage (run from project root, against the target DB):
 *   bunx tsx scripts/merge-duplicate-customers.ts                  # dry-run: plan for ALL groups
 *   bunx tsx scripts/merge-duplicate-customers.ts --apply          # merge ALL groups (auto survivor)
 *   bunx tsx scripts/merge-duplicate-customers.ts --keep <id> --merge <id>[,<id>...]          # dry-run, one group
 *   bunx tsx scripts/merge-duplicate-customers.ts --keep <id> --merge <id>[,<id>...] --apply  # merge one group
 *
 * Auto survivor = the record with the most related rows; ties broken by oldest
 * createdAt. Survivor's own non-empty fields always win; only empty fields are
 * backfilled. Conflicting non-empty values are listed before delete so nothing
 * is silently lost.
 */

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL })
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) })

async function relationTotal(customerId: string): Promise<number> {
  const c = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { _count: { select: RELATION_COUNT_SELECT } },
  })
  if (!c) return 0
  return Object.values(c._count).reduce((a, b) => a + b, 0)
}

/** Preview (always), then merge via merge.ts when --apply. Returns false on failure. */
async function mergeGroup(workshopId: string, survivorId: string, duplicateIds: string[], apply: boolean): Promise<boolean> {
  const input = { workshopId, survivorId, duplicateIds }
  const result = await getCustomerMergePreview(prisma, input)
  if (!result.ok) {
    console.error(`   ✗ ${result.error}`)
    return false
  }
  const { preview } = result
  console.log(`\n— Atölye ${workshopId} | Telefon ${preview.survivor.phone}`)
  console.log(`   SAKLANAN: ${preview.survivor.id}  ${preview.survivor.label}`)
  for (const d of preview.duplicates) console.log(`   BİRLEŞTİRİLEN → silinecek: ${d.id}  ${d.label}`)
  console.log(`   ↳ taşınacak satırlar: ${JSON.stringify(preview.totals)}`)
  if (preview.backfilled.length) console.log(`   ↳ backfill: ${preview.backfilled.join(", ")}`)
  for (const f of preview.conflicts) console.log(`   ⚠ çakışan alan "${MERGE_FIELD_LABELS[f]}" (saklanan korunur)`)

  if (!apply) {
    console.log("   (dry-run — değişiklik yapılmadı; uygulamak için --apply)")
    return true
  }
  const merged = await mergeCustomers(prisma, { ...input, actorUserId: undefined })
  if (!merged.ok) {
    console.error(`   ✗ ${merged.error}`)
    return false
  }
  console.log(`   ✓ birleştirildi — taşınan satırlar: ${JSON.stringify(merged.moved)}`)
  return true
}

function parseArgs(argv: string[]) {
  const apply = argv.includes("--apply")
  const keepIdx = argv.indexOf("--keep")
  const mergeIdx = argv.indexOf("--merge")
  const keep = keepIdx >= 0 ? argv[keepIdx + 1] : undefined
  const merge = mergeIdx >= 0 ? (argv[mergeIdx + 1] || "").split(",").map((s) => s.trim()).filter(Boolean) : undefined
  return { apply, keep, merge }
}

async function main() {
  const { apply, keep, merge } = parseArgs(process.argv.slice(2))

  // ---- Explicit single-group merge ------------------------------------------
  if (keep || merge) {
    if (!keep || !merge || merge.length === 0) {
      console.error("Kullanım: --keep <id> --merge <id>[,<id>...] [--apply]")
      return 2
    }
    const rows = await prisma.customer.findMany({
      where: { id: { in: [keep, ...merge] } },
      select: { id: true, workshopId: true, phone: true },
    })
    const byId = new Map(rows.map((r) => [r.id, r]))
    const survivor = byId.get(keep)
    if (!survivor) { console.error(`--keep ${keep} bulunamadı`); return 2 }
    const dups = merge.map((id) => byId.get(id))
    if (dups.some((d) => !d)) { console.error("Bazı --merge id'leri bulunamadı"); return 2 }
    const found = dups as NonNullable<(typeof dups)[number]>[]
    const badWs = found.find((d) => d.workshopId !== survivor.workshopId)
    if (badWs) { console.error(`GÜVENLİK: ${badWs.id} farklı atölyede — atölyeler arası birleştirme yapılmaz`); return 2 }
    const badPhone = found.find((d) => d.phone !== survivor.phone)
    if (badPhone) { console.error(`GÜVENLİK: ${badPhone.id} farklı telefonda (${badPhone.phone}) — yalnız aynı telefon birleştirilir`); return 2 }
    return (await mergeGroup(survivor.workshopId, keep, merge, apply)) ? 0 : 1
  }

  // ---- Auto: every duplicate group ------------------------------------------
  const groups = await prisma.customer.groupBy({
    by: ["workshopId", "phone"],
    _count: { _all: true },
    having: { phone: { _count: { gt: 1 } } },
  })
  if (groups.length === 0) {
    console.log("✓ Mükerrer telefon yok — birleştirilecek bir şey yok.")
    return 0
  }

  console.log(`${groups.length} mükerrer grup${apply ? " birleştiriliyor" : " (dry-run — plan)"}...`)
  let failed = 0
  for (const g of groups) {
    const members = await prisma.customer.findMany({
      where: { workshopId: g.workshopId, phone: g.phone },
      select: { id: true },
      orderBy: { createdAt: "asc" },
    })

    // Survivor = most related rows; tie → oldest (members are createdAt asc).
    const totals = new Map<string, number>()
    for (const m of members) totals.set(m.id, await relationTotal(m.id))
    let survivor = members[0]
    for (const m of members) {
      if ((totals.get(m.id) || 0) > (totals.get(survivor.id) || 0)) survivor = m
    }
    const dupIds = members.filter((m) => m.id !== survivor.id).map((m) => m.id)
    if (!(await mergeGroup(g.workshopId, survivor.id, dupIds, apply))) failed++
  }

  if (!apply) console.log("\nUygulamak için aynı komutu --apply ile çalıştır. Sonra find-duplicate-phones.ts'i tekrar çalıştırıp 0 doğrula.")
  return failed > 0 ? 1 : 0
}

main()
  .then((code) => process.exit(code))
  .catch((e) => { console.error(e); process.exit(1) })
  .finally(() => pool.end())
