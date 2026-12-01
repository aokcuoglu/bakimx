import { describe, expect, test } from "bun:test"
import { planClosedSessionRecovery } from "./closed-session"

const base = {
  effectiveWorkshopId: "home",
  effectiveRole: "owner" as const,
  effectiveClosed: true,
  staleSessionClosed: false,
}

describe("planClosedSessionRecovery (#1210)", () => {
  test("etkin şube açık, çerez de temiz: dokunma", () => {
    expect(
      planClosedSessionRecovery({ ...base, effectiveClosed: false, openMemberships: [] }),
    ).toEqual({ kind: "none" })
  })

  test("etkin şube açık ama çerez kapalı şubeyi gösteriyor: etkin şubeyle eşitle", () => {
    expect(
      planClosedSessionRecovery({
        ...base,
        effectiveClosed: false,
        staleSessionClosed: true,
        openMemberships: [{ workshopId: "home", role: "owner" }],
      }),
    ).toEqual({ kind: "auto", workshopId: "home", role: "owner" })
  })

  test("kapalı şube, açık üyelik yok: çıkış", () => {
    expect(planClosedSessionRecovery({ ...base, openMemberships: [] })).toEqual({ kind: "logout" })
  })

  test("kapalı şube, tek açık üyelik: otomatik geçiş, rol üyelikten gelir", () => {
    expect(
      planClosedSessionRecovery({
        ...base,
        openMemberships: [{ workshopId: "b2", role: "technician" }],
      }),
    ).toEqual({ kind: "auto", workshopId: "b2", role: "technician" })
  })

  test("kapalı şube, birden çok açık üyelik: seçim", () => {
    expect(
      planClosedSessionRecovery({
        ...base,
        openMemberships: [
          { workshopId: "b2", role: "owner" },
          { workshopId: "b3", role: "owner" },
        ],
      }),
    ).toEqual({ kind: "pick" })
  })
})
