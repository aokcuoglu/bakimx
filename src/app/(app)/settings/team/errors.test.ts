import { describe, expect, test, spyOn } from "bun:test"
import { Prisma } from "@prisma/client"
import { PasswordChangeRequiredError } from "@/lib/auth-errors"
import { SeatLimitError } from "@/lib/rbac"
import { toErr } from "./errors"

describe("team toErr", () => {
  test("a coded non-Prisma error keeps its own message", () => {
    const gate = new PasswordChangeRequiredError()
    expect((gate as { code?: string }).code).toBeDefined()
    expect(toErr(gate)).toEqual({ ok: false, error: gate.message })
    const coded = Object.assign(new Error("özel hata"), { code: "X_NEW" })
    expect(toErr(coded)).toEqual({ ok: false, error: "özel hata" })
  })

  test("a PrismaClientKnownRequestError is hidden behind the fallback", () => {
    const log = spyOn(console, "error").mockImplementation(() => {})
    const e = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
      code: "P2002",
      clientVersion: "x",
    })
    expect(toErr(e, "Kullanıcı oluşturulamadı")).toEqual({ ok: false, error: "Kullanıcı oluşturulamadı" })
    expect(toErr(e).error).toBe("İşlem başarısız")
    log.mockRestore()
  })

  test("SeatLimitError maps to the seat_limit code", () => {
    const e = new SeatLimitError("pro", 3, 3)
    expect(toErr(e)).toEqual({ ok: false, error: e.message, code: "seat_limit" })
  })

  test("a non-Error value falls back", () => {
    const log = spyOn(console, "error").mockImplementation(() => {})
    expect(toErr("boom")).toEqual({ ok: false, error: "İşlem başarısız" })
    log.mockRestore()
  })
})
