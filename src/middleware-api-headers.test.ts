import { afterAll, beforeEach, expect, mock, test } from "bun:test"
import { NextRequest } from "next/server"
import { installTransparentMock } from "@/lib/testing/transparent-mock"

/**
 * #1497 — istemcinin gönderdiği `x-bakimx-api-pathname` / `x-bakimx-pathname` başlıkları
 * `/api` isteğinde iletilmez: API yolu başlığı gerçek yolla ezilir, sayfa yolu başlığı düşer.
 * Next, ezilen istek başlıklarını `x-middleware-override-headers` (ad listesi) ve
 * `x-middleware-request-<ad>` (değer) olarak kodlar.
 */
await installTransparentMock(
  mock,
  "@/lib/session",
  { getSession: async () => ({ userId: "user-1", workshopId: "ws-1", role: "owner", surface: "tenant" }) },
  { beforeEach, afterAll },
)

const { middleware } = await import("./middleware")

test("sahte yol başlıkları /api isteğinde iletilmez", async () => {
  const response = await middleware(
    new NextRequest("http://localhost/api/cashbox/export", {
      headers: {
        "x-bakimx-api-pathname": "/api/technician/x",
        "x-bakimx-pathname": "/technician",
      },
    }),
  )

  const overridden = (response.headers.get("x-middleware-override-headers") ?? "").split(",")
  expect(response.headers.get("x-middleware-request-x-bakimx-api-pathname")).toBe("/api/cashbox/export")
  expect(overridden).toContain("x-bakimx-api-pathname")
  expect(overridden).not.toContain("x-bakimx-pathname")
  expect(response.headers.get("x-middleware-request-x-bakimx-pathname")).toBeNull()
})
