import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import {
  PATHNAME_HEADER,
  forwardedRequestHeaders,
  requestHeadersWithoutPathname,
  technicianGateRedirect,
} from "./technician-route-gate"

// #1490: kapı çerezdeki bayat rolü değil veritabanı rolünü kullanır.
const OFFICE_PATHS = ["/customers", "/cashbox", "/reports/collections", "/analytics", "/dashboard"]

describe("technicianGateRedirect", () => {
  test.each(["usta", "cirak", "staff"])("rolü düşürülmüş %s bayat manager çerezine rağmen ofis yolunda yönlenir", (dbRole) => {
    // Çerez "manager" diyor; kapı yalnız dbRole'e bakar.
    for (const pathname of OFFICE_PATHS) {
      expect(technicianGateRedirect({ dbRole, pathname })).toBe("/technician")
    }
  })

  test("rolü yükseltilmiş kullanıcı (çerezde usta, veritabanında manager) geçer", () => {
    for (const dbRole of ["owner", "manager"]) {
      for (const pathname of OFFICE_PATHS) {
        expect(technicianGateRedirect({ dbRole, pathname })).toBeNull()
      }
    }
  })

  test("teknisyen yolları yönlendirilmez (döngü yok)", () => {
    for (const pathname of ["/technician", "/technician/orders/1", "/account", "/settings/profile", "/orders/new"]) {
      expect(technicianGateRedirect({ dbRole: "usta", pathname })).toBeNull()
    }
  })

  test("/api/* kapıdan geçmez: ofis yolu listesinde değil ve middleware API'de başlık yazmaz", () => {
    // API istekleri (app) layout'unu render etmez; yine de yol başlığı yoksa karar verilmez.
    expect(technicianGateRedirect({ dbRole: "usta", pathname: null })).toBeNull()
    expect(technicianGateRedirect({ dbRole: "usta", pathname: undefined })).toBeNull()
  })

  test("satış yüzeyi ve yönetici taklidi davranışı değişmez", () => {
    expect(technicianGateRedirect({ dbRole: "usta", surface: "sales", pathname: "/customers" })).toBeNull()
    expect(technicianGateRedirect({ dbRole: "usta", impersonating: true, pathname: "/customers" })).toBeNull()
  })

  test("/admin/* ve herkese açık sayfalar kapı dışıdır", () => {
    for (const pathname of ["/admin", "/admin/sales", "/admin/users", "/login", "/satin-al/x", "/payment/result"]) {
      expect(technicianGateRedirect({ dbRole: "staff", pathname })).toBeNull()
    }
  })

  test("rolsüz kullanıcı yönlendirilmez", () => {
    expect(technicianGateRedirect({ dbRole: null, pathname: "/customers" })).toBeNull()
  })
})

describe("forwardedRequestHeaders", () => {
  test("istemcinin gönderdiği sahte yol başlığı middleware değeriyle ezilir", () => {
    const incoming = new Headers({ [PATHNAME_HEADER]: "/technician", "x-other": "keep" })
    const forwarded = forwardedRequestHeaders(incoming, "/customers")
    expect(forwarded.get(PATHNAME_HEADER)).toBe("/customers")
    expect(forwarded.get("x-other")).toBe("keep")
    // Sahte "/technician" ile kapı atlatılamaz: karar gerçek yola göre verilir.
    expect(
      technicianGateRedirect({ dbRole: "usta", pathname: forwarded.get(PATHNAME_HEADER) }),
    ).toBe("/technician")
  })

  test("gelen başlıklar değiştirilmez", () => {
    const incoming = new Headers({ [PATHNAME_HEADER]: "/technician" })
    forwardedRequestHeaders(incoming, "/customers")
    expect(incoming.get(PATHNAME_HEADER)).toBe("/technician")
  })
})

describe("kablolama", () => {
  const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, rel), "utf8")

  test("middleware: çıplak NextResponse.next() yok; sayfa dalı yol başlığını yazar, /api dalı siler", () => {
    const middleware = read("../middleware.ts")
    expect(middleware).toContain("forwardedRequestHeaders(request.headers, request.nextUrl.pathname)")
    expect(middleware).toContain("requestHeadersWithoutPathname(request.headers)")
    // Yapısal: her next() çağrısı `request` seçeneği taşır (yalnız iki yardımcıda).
    expect(middleware.match(/NextResponse\.next\(\)/g)).toBeNull()
    expect(middleware.match(/NextResponse\.next\(\{/g)).toHaveLength(2)
    const apiBlock = middleware.slice(
      middleware.indexOf('if (pathname.startsWith("/api/")) {'),
      middleware.indexOf("isSingleHost) {"),
    )
    expect(apiBlock).not.toContain("nextWithPathname(")
  })

  test("requestHeadersWithoutPathname sahte başlığı atar", () => {
    const stripped = requestHeadersWithoutPathname(new Headers({ [PATHNAME_HEADER]: "/technician", a: "b" }))
    expect(stripped.has(PATHNAME_HEADER)).toBe(false)
    expect(stripped.get("a")).toBe("b")
  })

  test("kapı sayfa render yolunda (getCurrentUser) ve layout'ta uygulanır", () => {
    expect(read("auth.ts")).toContain("await enforceTechnicianPageGate(user)")
    expect(read("../app/(app)/layout.tsx")).toContain("technicianGateRedirect(")
  })
})
