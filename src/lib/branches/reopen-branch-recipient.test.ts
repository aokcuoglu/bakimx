import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { resolveBranchReopenRecipient, type BranchReopenRecipientDb } from "./reopen-branch-recipient"

type Member = {
  id: string
  role: "owner" | "staff"
  isActive: boolean
  createdAt: number
  user: { email: string | null; isActive: boolean; createdAt: number }
}

const WS = "acc"

/** Prisma `where` + `orderBy` + `take` anlamını taklit eden bellek içi sahte. */
function fakeDb(members: Member[]): BranchReopenRecipientDb {
  return {
    workshopMembership: {
      findMany: async (args) =>
        members
          .filter(
            (m) =>
              args.where.workshopId === WS &&
              m.role === args.where.role &&
              m.isActive === args.where.isActive &&
              m.user.isActive === args.where.user.isActive &&
              (args.where.user.email.not === null ? m.user.email !== null : true),
          )
          .sort((a, b) => a.createdAt - b.createdAt || a.user.createdAt - b.user.createdAt || a.id.localeCompare(b.id))
          .slice(0, args.take)
          .map((m) => ({ user: { email: m.user.email } })),
    },
  }
}

const m = (id: string, email: string | null, over: Partial<Member> = {}, userOver: Partial<Member["user"]> = {}): Member => ({
  id,
  role: "owner",
  isActive: true,
  createdAt: 1,
  user: { email, isActive: true, createdAt: 1, ...userOver },
  ...over,
})

test("aktif sahip e-postasıyla seçilir", async () => {
  expect(await resolveBranchReopenRecipient(fakeDb([m("a", "s@x.com")]), WS, "w@x.com")).toEqual({ email: "s@x.com", kind: "owner" })
})

test("üyelik pasif, kullanıcı aktif: sahip seçilmez, atölye e-postasına düşer", async () => {
  const db = fakeDb([m("a", "s@x.com", { isActive: false })])
  expect(await resolveBranchReopenRecipient(db, WS, "w@x.com")).toEqual({ email: "w@x.com", kind: "workshop" })
  expect(await resolveBranchReopenRecipient(db, WS, null)).toEqual({ email: null, kind: null })
})

test("kullanıcı pasif: sahip seçilmez", async () => {
  const db = fakeDb([m("a", "s@x.com", {}, { isActive: false })])
  expect(await resolveBranchReopenRecipient(db, WS, "w@x.com")).toEqual({ email: "w@x.com", kind: "workshop" })
  expect(await resolveBranchReopenRecipient(db, WS, null)).toEqual({ email: null, kind: null })
})

test("sahip yok (yalnız personel)", async () => {
  const db = fakeDb([m("a", "p@x.com", { role: "staff" })])
  expect(await resolveBranchReopenRecipient(db, WS, null)).toEqual({ email: null, kind: null })
  expect(await resolveBranchReopenRecipient(db, WS, "w@x.com")).toEqual({ email: "w@x.com", kind: "workshop" })
})

test("e-postasız sahip atlanır: sıradaki sahip, yoksa atölye", async () => {
  expect(await resolveBranchReopenRecipient(fakeDb([m("a", null), m("b", "b@x.com", { createdAt: 2 })]), WS, "w@x.com")).toEqual({
    email: "b@x.com",
    kind: "owner",
  })
  expect(await resolveBranchReopenRecipient(fakeDb([m("a", null)]), WS, "w@x.com")).toEqual({ email: "w@x.com", kind: "workshop" })
})

test("sıralama: en eski üyelik, eşitlikte kullanıcı kaydı, sonra kimlik", async () => {
  const db = fakeDb([
    m("c", "c@x.com", { createdAt: 5 }),
    m("b", "b@x.com", { createdAt: 3 }, { createdAt: 9 }),
    m("a", "a@x.com", { createdAt: 3 }, { createdAt: 2 }),
  ])
  expect((await resolveBranchReopenRecipient(db, WS, null)).email).toBe("a@x.com")
})

test("kaynak sözleşmesi: tek sahip tanımı, betikten içe aktarılabilir", () => {
  const src = readFileSync(new URL("./reopen-branch-recipient.ts", import.meta.url), "utf8")
  expect(src).toContain("activeAccountOwnerWhere(")
  expect(src).not.toContain('from "@/')
  expect(src).not.toContain("server-only")
  expect(src).not.toContain("owner-recipient")
})
