import { describe, expect, test } from "bun:test"
import { GENERIC_REQUEST_ERROR, responseErrorMessage } from "./response-error-message"

describe("responseErrorMessage", () => {
  test("JSON error alanını döndürür", async () => {
    const res = Response.json({ error: "Planınız bu işlemi desteklemiyor", code: "plan_locked" }, { status: 403 })
    expect(await responseErrorMessage(res)).toBe("Planınız bu işlemi desteklemiyor")
  })
  test("JSON olmayan gövdede genel mesaj", async () => {
    expect(await responseErrorMessage(new Response("<html>", { status: 502 }))).toBe(GENERIC_REQUEST_ERROR)
  })
  test("error alanı yoksa ya da boşsa genel mesaj", async () => {
    expect(await responseErrorMessage(Response.json({ code: "x" }, { status: 403 }))).toBe(GENERIC_REQUEST_ERROR)
    expect(await responseErrorMessage(Response.json({ error: " " }, { status: 403 }))).toBe(GENERIC_REQUEST_ERROR)
  })
})
