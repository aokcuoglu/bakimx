import { describe, expect, test } from "bun:test"
import { planClosedSessionRecovery } from "./closed-session"

const base = {
  isActive: true,
  impersonating: false,
  effectiveWorkshopId: "home",
  effectiveRole: "owner" as const,
  effectiveClosed: true,
  staleSessionClosed: false,
}
const b2 = { workshopId: "b2", role: "technician" as const }
const b3 = { workshopId: "b3", role: "owner" as const }

describe("planClosedSessionRecovery (#1210)", () => {
  test("etkin şube açık, çerez temiz: dokunma", () => {
    expect(planClosedSessionRecovery({ ...base, effectiveClosed: false, openMemberships: [] })).toEqual({
      kind: "none",
    })
  })

  test("çerez kapalı şubeyi gösteriyor, tek açık üyelik: otomatik, rol üyelikten", () => {
    expect(
      planClosedSessionRecovery({
        ...base,
        effectiveClosed: false,
        staleSessionClosed: true,
        openMemberships: [{ workshopId: "home", role: "owner" }],
      }),
    ).toEqual({ kind: "auto", workshopId: "home", role: "owner" })
  })

  test("çerez kapalı şubeyi gösteriyor, 2+ açık üyelik: seçim", () => {
    expect(
      planClosedSessionRecovery({
        ...base,
        effectiveClosed: false,
        staleSessionClosed: true,
        openMemberships: [{ workshopId: "home", role: "owner" }, b3],
      }),
    ).toEqual({ kind: "pick" })
  })

  test("kapalı şube, açık üyelik yok: çıkış", () => {
    expect(planClosedSessionRecovery({ ...base, openMemberships: [] })).toEqual({ kind: "logout" })
  })

  test("kapalı şube, tek açık üyelik: otomatik geçiş", () => {
    expect(planClosedSessionRecovery({ ...base, openMemberships: [b2] })).toEqual({
      kind: "auto",
      workshopId: "b2",
      role: "technician",
    })
  })

  test("kapalı şube, 2+ açık üyelik: seçim", () => {
    expect(planClosedSessionRecovery({ ...base, openMemberships: [b2, b3] })).toEqual({ kind: "pick" })
  })

  test("taklit + kapalı şube: salt-okunur, aktif/pasif fark etmez, çıkış YOK", () => {
    for (const isActive of [true, false]) {
      expect(
        planClosedSessionRecovery({ ...base, isActive, impersonating: true, openMemberships: [b2] }),
      ).toEqual({ kind: "readonly" })
    }
  })

  test("taklit + açık şube: dokunma", () => {
    expect(
      planClosedSessionRecovery({ ...base, impersonating: true, effectiveClosed: false, openMemberships: [] }),
    ).toEqual({ kind: "none" })
  })

  test("pasif hesap: şube kapalıysa çıkış, açıksa dokunma", () => {
    expect(planClosedSessionRecovery({ ...base, isActive: false, openMemberships: [b2] })).toEqual({
      kind: "logout",
    })
    expect(
      planClosedSessionRecovery({ ...base, isActive: false, effectiveClosed: false, openMemberships: [] }),
    ).toEqual({ kind: "none" })
  })
})
