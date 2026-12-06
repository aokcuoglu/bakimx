import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { actionAwareRedirect, technicianRedirect } from "./technician-redirect"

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

const actionPost = (url: string) => new Request(url, { method: "POST", headers: { "next-action": "abc" } })

describe("actionAwareRedirect login yönlendirmesi (#1521)", () => {
  test("tek ana makine: başlık görelidir, sorguyu korur (request.url 0.0.0.0 olsa da)", () => {
    const res = actionAwareRedirect(
      actionPost("https://0.0.0.0:3000/orders"),
      new URL("/login?redirect=%2Forders", "https://0.0.0.0:3000"),
    )
    expect(res.status).toBe(303)
    expect(res.headers.get("x-action-redirect")).toBe("/login?redirect=%2Forders;push")
    expect(res.headers.get("content-type")).toBe("text/plain")
  })

  test("prod: LANDING_ORIGIN hedefi mutlak başlıkla gider (tam sayfa gezinti)", () => {
    const target = "https://bakimx.com/login?redirect=https%3A%2F%2Fapp.bakimx.com%2Forders%3Fa%3D1"
    const res = actionAwareRedirect(actionPost("https://0.0.0.0:3000/orders"), target, {
      externalOrigin: "https://bakimx.com",
    })
    expect(res.status).toBe(303)
    expect(res.headers.get("x-action-redirect")).toBe(`${target};push`)
  })

  test("externalOrigin dışındaki hedef mutlak başlığa dönmez", () => {
    const res = actionAwareRedirect(actionPost("http://x/y"), "https://evil.example/login", {
      externalOrigin: "https://bakimx.com",
    })
    expect(res.headers.get("x-action-redirect")).toBe("/login;push")
  })

  test("baştaki // teke indirilir (protokol-göreli kaçış yok)", () => {
    const res = actionAwareRedirect(actionPost("http://x/y"), "https://app.bakimx.com//evil.com/x?a=1")
    const header = res.headers.get("x-action-redirect") ?? ""
    expect(header).toBe("/evil.com/x?a=1;push")
    expect(header.startsWith("//")).toBe(false)
  })

  test("göreli başlıktaki ; yüzde-kodlanır, Next'in split(';')'i yönlendirme türünü bozmaz", () => {
    const res = actionAwareRedirect(actionPost("http://x/y"), "https://app.bakimx.com/a;b?c=d;e")
    const header = res.headers.get("x-action-redirect") ?? ""
    expect(header).toBe("/a%3Bb?c=d%3Be;push")
    expect(header.split(";")).toEqual(["/a%3Bb?c=d%3Be", "push"])
  })

  test("sayfa GET isteği eski düz yönlendirmeyi alır", () => {
    const target = "https://bakimx.com/login?redirect=x"
    const res = actionAwareRedirect(new Request("https://app.bakimx.com/orders"), target, {
      externalOrigin: "https://bakimx.com",
    })
    expect(res.status).toBe(307)
    expect(res.headers.get("location")).toBe(target)
    expect(res.headers.get("x-action-redirect")).toBeNull()
  })

  test("middleware: /login'e giden çıplak NextResponse.redirect( yok, iki login yönlendirmesi yardımcıdan geçer", () => {
    const source = readFileSync(join(import.meta.dir, "..", "middleware.ts"), "utf8")
    // guardBounce'taki döngü kesici (clearSession(...)) oturumsuz action değil, /login'in kendi sayfasıdır.
    const bare = source
      .split("\n")
      .filter((l) => !l.trim().startsWith("*") && !l.trim().startsWith("//"))
      .filter((l) => l.includes("NextResponse.redirect(") && !l.includes("clearSession("))
      .filter((l) => l.includes("/login") || l.includes("loginUrl"))
    expect(bare).toEqual([])
    expect((source.match(/actionAwareRedirect\(/g) ?? []).length).toBe(2)
    expect(source).toContain("externalOrigin: LANDING_ORIGIN")
  })
})
