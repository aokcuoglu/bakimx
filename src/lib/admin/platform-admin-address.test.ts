import { afterEach, beforeEach, expect, test } from "bun:test"
import { isPlatformAdminAddress, type PlatformAdminAddressDb } from "./platform-admin-address"

const original = process.env.ADMIN_EMAILS

beforeEach(() => {
  process.env.ADMIN_EMAILS = "Root@Example.com, ops@example.com"
})
afterEach(() => {
  if (original === undefined) delete process.env.ADMIN_EMAILS
  else process.env.ADMIN_EMAILS = original
})

/** Saklanan adresleri harf duyarsız eşleyen sahte db; tablo satırı olanlar `admins`. */
function fakeDb(admins: string[]) {
  const calls: string[] = []
  const db: PlatformAdminAddressDb = {
    user: {
      async findFirst({ where }) {
        calls.push(where.email.equals)
        const hit = admins.some((a) => a.toLowerCase() === where.email.equals.toLowerCase())
        return hit ? { id: "u1" } : null
      },
    },
  }
  return { db, calls }
}

test("ADMIN_EMAILS listesindeki adres engellenir, tabloya bakılmaz", async () => {
  const { db, calls } = fakeDb([])
  expect(await isPlatformAdminAddress(db, "ops@example.com")).toBe(true)
  expect(calls).toEqual([])
})

test("PlatformAdmin satırı olan kullanıcının adresi engellenir", async () => {
  const { db } = fakeDb(["staff@example.com"])
  expect(await isPlatformAdminAddress(db, "staff@example.com")).toBe(true)
})

test("harf farkı env ve tabloda engeli kaldırmaz", async () => {
  const { db } = fakeDb(["Staff@Example.com"])
  expect(await isPlatformAdminAddress(db, "ROOT@example.COM")).toBe(true)
  expect(await isPlatformAdminAddress(db, "staff@example.com")).toBe(true)
})

test("normal adres engellenmez", async () => {
  const { db } = fakeDb(["staff@example.com"])
  expect(await isPlatformAdminAddress(db, "customer@example.com")).toBe(false)
})
