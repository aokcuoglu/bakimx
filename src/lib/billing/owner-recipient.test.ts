import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { notifyAddonCancellationCleared, type CancellationNoticeDb } from "@/lib/admin/addon-cancellation-notice"
import type { SystemEmailLogEntry } from "@/lib/emails/send-system-email"
import { resolveOwnerRecipient, type OwnerRecipientDb } from "./owner-recipient"

type Member = {
  id: string
  /** Üyelik rolü (`User.role` ile senkron OLMAYABİLİR). */
  role: "owner" | "staff"
  isActive: boolean
  createdAt: number
  user: {
    id: string
    email: string | null
    firstName: string | null
    isActive: boolean
    createdAt: number
    /** Kullanıcının ev atölyesi. */
    workshopId: string | null
    /** `User.role`: ev atölyesinde yetkili rol. */
    role: "owner" | "staff"
  }
}

const WS = "w1"

/** Prisma'nın `where` + `orderBy` + `take` anlamını taklit eden bellek içi sahte. */
function fakeDb(members: Member[], workshopEmail: string | null): OwnerRecipientDb & CancellationNoticeDb {
  return {
    workshopMembership: {
      findMany: async (args) => {
        const rows = members
          .filter(
            (m) =>
              m.role === args.where.role &&
              m.isActive &&
              m.user.isActive &&
              m.user.email !== null &&
              !(m.user.workshopId === args.where.NOT.user.workshopId && m.user.role !== "owner"),
          )
          .sort((a, b) => a.createdAt - b.createdAt || a.user.createdAt - b.user.createdAt || a.id.localeCompare(b.id))
          .slice(0, args.take)
        return rows.map((m) => ({ user: { email: m.user.email, firstName: m.user.firstName } }))
      },
    },
    user: {
      findFirst: async (args) => {
        const u = members
          .map((m) => m.user)
          .filter((u) => u.workshopId === args.where.workshopId && u.role === "owner" && u.isActive && u.email !== null)
          .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0]
        return u ? { email: u.email, firstName: u.firstName } : null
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
  user: { id: `u-${id}`, email, firstName: id, isActive: true, createdAt: 10, workshopId: WS, role: "owner", ...userOver },
  ...over,
})

const row = { key: "vinLookup" as const, name: "Şaseden parça", effectiveQuantity: 1, effectiveAt: new Date("2026-12-01T00:00:00.000Z") }

async function noticeRecipient(db: CancellationNoticeDb): Promise<string | null> {
  const sent: string[] = []
  const logs: SystemEmailLogEntry[] = []
  await notifyAddonCancellationCleared(
    db,
    { accountWorkshopId: WS, row },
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
  { name: "personel sahip sayılmaz", members: [m("a", "a@x.com", { role: "staff" }, { role: "staff" })], workshopEmail: "w@x.com", expected: "w@x.com" },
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
  {
    name: "terfi eden sahip (bayat personel üyeliği) User.role ile bulunur",
    members: [m("b", "b@x.com", { role: "staff" })],
    workshopEmail: "w@x.com",
    expected: "b@x.com",
  },
  {
    name: "görevden alınan eski sahip (bayat sahip üyeliği) seçilmez; yeni sahip seçilir",
    members: [
      m("a", "a@x.com", { createdAt: 50 }, { role: "staff" }),
      m("b", "b@x.com", { role: "staff", createdAt: 200 }, { role: "owner" }),
    ],
    workshopEmail: "w@x.com",
    expected: "b@x.com",
  },
  {
    name: "görevden alınan eski sahip tek başına: atölye e-postasına düşer",
    members: [m("a", "a@x.com", {}, { role: "staff" })],
    workshopEmail: "w@x.com",
    expected: "w@x.com",
  },
  {
    name: "çok şubeli sahip: ev atölyesi başka şube, üyelikle bulunur",
    members: [m("a", "a@x.com", {}, { workshopId: "w-other", role: "owner" })],
    workshopEmail: "w@x.com",
    expected: "a@x.com",
  },
  {
    name: "başka şubede personel olan ev atölyesi dışı kullanıcı üyelik sahibiyse seçilir",
    members: [m("a", "a@x.com", {}, { workshopId: "w-other", role: "staff" })],
    workshopEmail: null,
    expected: "a@x.com",
  },
  { name: "ikisi de eşitse üyelik kimliği kazanır", members: [m("z", "z@x.com"), m("a", "a@x.com")], workshopEmail: null, expected: "a@x.com" },
]

for (const c of cases) {
  test(`aynı veri, aynı alıcı (yaşam döngüsü yardımcısı = iptal bildirimi): ${c.name}`, async () => {
    const db = fakeDb(c.members, c.workshopEmail)
    const lifecycle = await resolveOwnerRecipient(db, WS, c.workshopEmail)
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
