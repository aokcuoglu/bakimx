import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { notifyAddonCancellationCleared, type CancellationNoticeDb } from "@/lib/admin/addon-cancellation-notice"
import type { SystemEmailLogEntry } from "@/lib/emails/send-system-email"
import { resolveOwnerRecipient, type OwnerRecipientDb } from "./owner-recipient"

type Member = {
  id: string
  role: "owner" | "staff"
  isActive: boolean
  createdAt: number
  user: { email: string | null; firstName: string | null; isActive: boolean; createdAt: number }
}

/** Prisma'nın `where` + `orderBy` + `take` anlamını taklit eden bellek içi sahte. */
function fakeDb(members: Member[], workshopEmail: string | null): OwnerRecipientDb & CancellationNoticeDb {
  return {
    workshopMembership: {
      findMany: async (args) => {
        const rows = members
          .filter((m) => m.role === args.where.role && m.isActive && m.user.isActive && m.user.email !== null)
          .sort((a, b) => a.createdAt - b.createdAt || a.user.createdAt - b.user.createdAt || a.id.localeCompare(b.id))
          .slice(0, args.take)
        return rows.map((m) => ({ user: { email: m.user.email, firstName: m.user.firstName } }))
      },
    },
    workshop: { findUnique: async () => ({ name: "Usta Oto", email: workshopEmail }) },
  }
}

const m = (id: string, email: string | null, over: Partial<Member> = {}, userOver: Partial<Member["user"]> = {}): Member => ({
  id,
  role: "owner",
  isActive: true,
  createdAt: 100,
  user: { email, firstName: id, isActive: true, createdAt: 10, ...userOver },
  ...over,
})

const row = { key: "vinLookup" as const, name: "Şaseden parça", effectiveQuantity: 1, effectiveAt: new Date("2026-12-01T00:00:00.000Z") }

async function noticeRecipient(db: CancellationNoticeDb): Promise<string | null> {
  const sent: string[] = []
  const logs: SystemEmailLogEntry[] = []
  await notifyAddonCancellationCleared(
    db,
    { accountWorkshopId: "w1", row },
    {
      send: async (to) => {
        sent.push(to)
        return { success: true, providerId: "p" }
      },
      log: async (e) => {
        logs.push(e)
      },
    },
  )
  return sent[0] ?? null
}

const cases: { name: string; members: Member[]; workshopEmail: string | null; expected: string | null }[] = [
  { name: "tek sahip", members: [m("a", "a@x.com")], workshopEmail: "w@x.com", expected: "a@x.com" },
  { name: "sahip yoksa atölye e-postası", members: [], workshopEmail: "w@x.com", expected: "w@x.com" },
  { name: "ikisi de yok", members: [m("a", null)], workshopEmail: null, expected: null },
  { name: "personel sahip sayılmaz", members: [m("a", "a@x.com", { role: "staff" })], workshopEmail: "w@x.com", expected: "w@x.com" },
  { name: "pasif üyelik atlanır", members: [m("a", "a@x.com", { isActive: false }), m("b", "b@x.com", { createdAt: 200 })], workshopEmail: null, expected: "b@x.com" },
  { name: "pasif kullanıcı atlanır", members: [m("a", "a@x.com", {}, { isActive: false }), m("b", "b@x.com", { createdAt: 200 })], workshopEmail: null, expected: "b@x.com" },
  { name: "e-postasız ilk sahip atlanır", members: [m("a", null), m("b", "b@x.com", { createdAt: 200 })], workshopEmail: null, expected: "b@x.com" },
  { name: "en eski üyelik kazanır", members: [m("a", "a@x.com", { createdAt: 300 }), m("b", "b@x.com", { createdAt: 200 })], workshopEmail: null, expected: "b@x.com" },
  {
    name: "üyelik eşitse en eski kullanıcı kaydı kazanır",
    members: [m("a", "a@x.com", {}, { createdAt: 50 }), m("b", "b@x.com", {}, { createdAt: 20 })],
    workshopEmail: null,
    expected: "b@x.com",
  },
  { name: "ikisi de eşitse üyelik kimliği kazanır", members: [m("z", "z@x.com"), m("a", "a@x.com")], workshopEmail: null, expected: "a@x.com" },
]

for (const c of cases) {
  test(`aynı veri, aynı alıcı (yaşam döngüsü yardımcısı = iptal bildirimi): ${c.name}`, async () => {
    const db = fakeDb(c.members, c.workshopEmail)
    const lifecycle = await resolveOwnerRecipient(db, "w1", c.workshopEmail)
    expect(lifecycle.email).toBe(c.expected)
    expect(await noticeRecipient(db)).toBe(c.expected)
  })
}

test("ad, seçilen sahibin adıdır; sahip yoksa boş", async () => {
  const db = fakeDb([m("a", "a@x.com", { createdAt: 300 }, {}), m("b", "b@x.com", { createdAt: 200 })], null)
  expect((await resolveOwnerRecipient(db, "w1", null)).firstName).toBe("b")
  expect((await resolveOwnerRecipient(fakeDb([], "w@x.com"), "w1", "w@x.com")).firstName).toBe("")
})

test("lifecycle.ts kendi sahip sorgusunu yazmaz, ortak yardımcıyı kullanır", () => {
  const src = readFileSync(new URL("./lifecycle.ts", import.meta.url), "utf8")
  expect(src).toContain("resolveOwnerRecipient(prisma,")
  expect(src).not.toMatch(/prisma\.user\.findFirst\(\{\s*where:\s*\{\s*workshopId,\s*role: "owner"/)
})
