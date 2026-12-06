import { describe, expect, test } from "bun:test"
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
    expect(res.headers.get("x-action-redirect")).toBe(`${TARGET};push`)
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
