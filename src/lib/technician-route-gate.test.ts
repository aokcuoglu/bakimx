import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import {
  API_PATHNAME_HEADER,
  PATHNAME_HEADER,
  apiRequestHeaders,
  forwardedRequestHeaders,
  requestHeadersWithoutPathname,
  technicianApiGateDenied,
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

  test("/api/* kapıdan geçmez: sayfa kapısı karar vermez (API kapısı technicianApiGateDenied)", () => {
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
    expect(middleware).toContain("apiRequestHeaders(request.headers, request.nextUrl.pathname)")
    // Yapısal: her next() çağrısı `request` seçeneği taşır (yalnız iki yardımcıda).
    expect(middleware.match(/NextResponse\.next\(\)/g)).toBeNull()
    expect(middleware.match(/NextResponse\.next\(\{/g)).toHaveLength(2)
    const apiBlock = middleware.slice(
      middleware.indexOf('if (pathname.startsWith("/api/")) {'),
      middleware.indexOf("isSingleHost) {"),
    )
    expect(apiBlock).not.toContain("nextWithPathname(")
  })

  test("api kapısı requireIdentity içinde uygulanır, middleware rol kararı vermez (#1497)", () => {
    expect(read("auth.ts")).toContain("await enforceTechnicianApiGate(user)")
    expect(read("../middleware.ts")).not.toContain("technicianApiGateDenied")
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

describe("technicianApiGateDenied (#1497)", () => {
  const DENIED = ["/api/cashbox/export", "/api/settings/branding", "/api/branches", "/api/billing/orders/1/receipt"]
  const ALLOWED = [
    "/api/technician/push",
    "/api/orders/items",
    "/api/intakes/photos",
    "/api/customers",
    "/api/branches/switch",
    "/api/account/profile",
  ]

  test.each(["usta", "cirak", "staff"])("rolü düşürülmüş %s ofis API'sinde reddedilir, teknisyen uçlarında geçer", (dbRole) => {
    for (const apiPathname of DENIED) expect(technicianApiGateDenied({ dbRole, apiPathname })).toBe(true)
    for (const apiPathname of ALLOWED) expect(technicianApiGateDenied({ dbRole, apiPathname })).toBe(false)
  })

  test("yönetici/sahip (rolü yükseltilmiş dahil) engellenmez", () => {
    for (const dbRole of ["owner", "manager"]) {
      for (const apiPathname of DENIED) expect(technicianApiGateDenied({ dbRole, apiPathname })).toBe(false)
    }
  })

  test("başlık yok, /api dışı yol, taklit ya da rolsüz: karar yok", () => {
    expect(technicianApiGateDenied({ dbRole: "usta", apiPathname: null })).toBe(false)
    expect(technicianApiGateDenied({ dbRole: "usta", apiPathname: "/customers" })).toBe(false)
    expect(technicianApiGateDenied({ dbRole: "usta", impersonating: true, apiPathname: DENIED[0] })).toBe(false)
    expect(technicianApiGateDenied({ dbRole: null, apiPathname: DENIED[0] })).toBe(false)
  })

  test("ön ek sınırı: /api/ordersX ve /api/branches/switchX teknisyene açık değil", () => {
    expect(technicianApiGateDenied({ dbRole: "usta", apiPathname: "/api/ordersX" })).toBe(true)
    expect(technicianApiGateDenied({ dbRole: "usta", apiPathname: "/api/branches/switchX" })).toBe(true)
  })
})

describe("apiRequestHeaders (#1497)", () => {
  test("sahte API başlığı ezilir, sayfa başlığı atılır", () => {
    const incoming = new Headers({ [API_PATHNAME_HEADER]: "/api/technician/x", [PATHNAME_HEADER]: "/technician", a: "b" })
    const out = apiRequestHeaders(incoming, "/api/cashbox/export")
    expect(out.get(API_PATHNAME_HEADER)).toBe("/api/cashbox/export")
    expect(out.has(PATHNAME_HEADER)).toBe(false)
    expect(out.get("a")).toBe("b")
    expect(incoming.get(API_PATHNAME_HEADER)).toBe("/api/technician/x")
  })

  test("sayfa isteğinde istemcinin API başlığı atılır", () => {
    const out = forwardedRequestHeaders(new Headers({ [API_PATHNAME_HEADER]: "/api/technician/x" }), "/customers")
    expect(out.has(API_PATHNAME_HEADER)).toBe(false)
  })
})
