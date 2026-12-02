import { describe, expect, test } from "bun:test"
import { z } from "zod"
import { UserFacingError } from "@/lib/user-error"
import { readJsonObject, readJsonOrThrow } from "./json-response"

const schema = z.object({ quote: z.object({ id: z.string() }) })

describe("readJsonObject", () => {
  test("returns a JSON object", async () => {
    await expect(readJsonObject(Response.json({ quote: { id: "opaque" } }), schema)).resolves.toEqual({ quote: { id: "opaque" } })
  })

  test.each([
    new Response("<html>upstream failure</html>", { status: 502, headers: { "content-type": "text/html" } }),
    new Response("not-json", { status: 200, headers: { "content-type": "application/json" } }),
  ])("fails with a controlled message for malformed responses", async (response) => {
    await expect(readJsonObject(response, schema)).rejects.toThrow("Sunucudan geçersiz yanıt alındı")
    await expect(readJsonObject(response.clone(), schema)).rejects.toBeInstanceOf(UserFacingError)
  })

  test("fails with the same controlled message for a wrong JSON shape", async () => {
    await expect(readJsonObject(Response.json({ quote: {} }), schema)).rejects.toThrow("Sunucudan geçersiz yanıt alındı")
  })
})

describe("readJsonOrThrow", () => {
  const html = () => new Response("<html>bad gateway</html>", { status: 502, headers: { "content-type": "text/html" } })

  test("returns the parsed body on 2xx", async () => {
    await expect(readJsonOrThrow(Response.json({ quote: { id: "q" } }), schema, "yedek")).resolves.toEqual({ quote: { id: "q" } })
  })

  test("non-2xx JSON error surfaces the server's text as a UserFacingError", async () => {
    const response = Response.json({ error: "Kota doldu", code: "x", gate: "y" }, { status: 429 })
    const error = await readJsonOrThrow(response, schema, "yedek").catch((e: unknown) => e)
    expect(error).toBeInstanceOf(UserFacingError)
    expect((error as Error).message).toBe("Kota doldu")
  })

  test("non-2xx without an error text falls back", async () => {
    await expect(readJsonOrThrow(Response.json({ status: "upstream_error" }, { status: 502 }), schema, "yedek")).rejects.toThrow("yedek")
  })

  test("non-2xx HTML body gives the controlled invalid-response text", async () => {
    await expect(readJsonOrThrow(html(), schema, "yedek")).rejects.toThrow("Sunucudan geçersiz yanıt alındı")
  })

  test("2xx with a wrong shape gives the invalid-response text", async () => {
    await expect(readJsonOrThrow(Response.json({ quote: {} }), schema, "yedek")).rejects.toThrow("Sunucudan geçersiz yanıt alındı")
  })
})
