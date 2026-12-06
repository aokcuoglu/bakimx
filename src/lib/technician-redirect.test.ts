import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { technicianRedirect } from "./technician-redirect"

const TARGET = "http://localhost/technician"

describe("technicianRedirect (#1516)", () => {
  test("server action POST'a istemcinin tanıdığı action-redirect yanıtı verir", () => {
    const res = technicianRedirect(
      new Request("http://localhost/settings/members-and-teams/teams", {
        method: "POST",
        headers: { "next-action": "abc" },
      }),
      TARGET,
    )
    expect(res.status).toBe(303)
    expect(res.headers.get("x-action-redirect")).toBe("/technician;push")
    expect(res.headers.get("content-type")).toBe("text/plain")
    expect(res.headers.get("location")).toBeNull()
  })

  test("sayfa isteği düz yönlendirme alır", () => {
    const res = technicianRedirect(new Request("http://localhost/settings/members-and-teams/teams"), TARGET)
    expect(res.status).toBe(307)
    expect(res.headers.get("location")).toBe(TARGET)
  })

  test("action başlığı olmayan POST düz yönlendirme alır", () => {
    const res = technicianRedirect(new Request("http://localhost/x", { method: "POST" }), TARGET)
    expect(res.headers.get("x-action-redirect")).toBeNull()
  })
})

describe("technicianRedirect başlığı yol-yalnızdır", () => {
  test("bağlanma adresi ve mutlak hedef olsa da şema/sunucu içermez", () => {
    const res = technicianRedirect(
      new Request("http://0.0.0.0:3000/settings/members-and-teams/teams", {
        method: "POST",
        headers: { "next-action": "abc" },
      }),
      "https://app.bakimx.com/technician",
    )
    const header = res.headers.get("x-action-redirect") ?? ""
    expect(header).toBe("/technician;push")
    expect(header.startsWith("/")).toBe(true)
    expect(header).not.toContain("://")
  })
})

describe("middleware teknisyen yönlendirmesi kaynak taraması", () => {
  const source = readFileSync(join(import.meta.dir, "..", "middleware.ts"), "utf8")

  test("technicianRedirect( tam iki yerde çağrılır", () => {
    const calls = source.match(/technicianRedirect\(/g) ?? []
    // Biri içe aktarma satırında değil, iki çağrı yerinde (tek ana makine + app ana makinesi).
    expect(calls.length).toBe(2)
  })

  test("/technician'a giden çıplak NextResponse.redirect( yok", () => {
    const bare = [...source.matchAll(/NextResponse\.redirect\(([^)]*\)?[^)]*)\)/g)]
      .map((m) => m[1])
      .filter((arg) => arg.includes("/technician"))
    expect(bare).toEqual([])
  })
})
