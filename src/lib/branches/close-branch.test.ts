import { describe, expect, test } from "bun:test"
import {
  BRANCH_CLOSE_ERRORS,
  evaluateBranchCloseEligibility,
  isOpenAppointment,
  openAppointmentWhere,
  planBranchCloseStaleLinks,
  planBranchCloseUsers,
  type BranchCloseEligibilityInput,
} from "./close-branch"

const ok: BranchCloseEligibilityInput = {
  isAccountSession: true,
  actorRole: "owner",
  impersonating: false,
  organizationId: "org-1",
  accountWorkshopId: "acc",
  branchId: "br-1",
  target: { organizationId: "org-1", kind: "customer", closedAt: null },
  inServiceOrders: 0,
  openAppointments: 0,
}

function reason(input: Partial<BranchCloseEligibilityInput>) {
  const result = evaluateBranchCloseEligibility({ ...ok, ...input })
  return result.ok ? "ok" : result.reason
}

describe("evaluateBranchCloseEligibility (#1176)", () => {
  test("açık, engelsiz şube kapatılabilir", () => {
    expect(evaluateBranchCloseEligibility(ok)).toEqual({ ok: true })
  })

  test("her geçersiz durum kendi Türkçe hatasını verir", () => {
    expect(reason({ isAccountSession: false })).toBe("not_account")
    expect(reason({ actorRole: "manager" })).toBe("not_owner")
    expect(reason({ impersonating: true })).toBe("impersonating")
    expect(reason({ target: null })).toBe("not_found")
    expect(reason({ target: { organizationId: "org-2", kind: "customer", closedAt: null } })).toBe("not_found")
    expect(reason({ target: { organizationId: "org-1", kind: "internal", closedAt: null } })).toBe("not_found")
    expect(reason({ organizationId: null, target: { organizationId: null, kind: "customer", closedAt: null } })).toBe(
      "not_found",
    )
    expect(reason({ branchId: "acc" })).toBe("is_account")
    expect(reason({ target: { organizationId: "org-1", kind: "customer", closedAt: new Date() } })).toBe(
      "already_closed",
    )
    expect(reason({ inServiceOrders: 2 })).toBe("in_service")
    expect(reason({ openAppointments: 1 })).toBe("open_appointments")

    const result = evaluateBranchCloseEligibility({ ...ok, isAccountSession: false })
    expect(result).toEqual({ ok: false, reason: "not_account", error: "Şubeler ana şubeden yönetilir." })
  })

  test("kontroller sabit sırayla yapılır: oturum → hedef → engeller", () => {
    const all: Partial<BranchCloseEligibilityInput> = {
      isAccountSession: false,
      actorRole: "staff",
      impersonating: true,
      target: null,
      branchId: "acc",
      inServiceOrders: 3,
      openAppointments: 4,
    }
    expect(reason(all)).toBe("not_account")
    expect(reason({ ...all, isAccountSession: true })).toBe("not_owner")
    expect(reason({ ...all, isAccountSession: true, actorRole: "owner" })).toBe("impersonating")
    expect(reason({ ...all, isAccountSession: true, actorRole: "owner", impersonating: false })).toBe("not_found")
    const withTarget = {
      ...all,
      isAccountSession: true,
      actorRole: "owner" as const,
      impersonating: false,
      target: { organizationId: "org-1", kind: "customer" as const, closedAt: new Date() },
    }
    expect(reason(withTarget)).toBe("is_account")
    expect(reason({ ...withTarget, branchId: "br-1" })).toBe("already_closed")
    expect(reason({ ...withTarget, branchId: "br-1", target: ok.target })).toBe("in_service")
    expect(reason({ ...withTarget, branchId: "br-1", target: ok.target, inServiceOrders: 0 })).toBe(
      "open_appointments",
    )
  })

  test("engel sayıları mesajda görünür", () => {
    const inService = evaluateBranchCloseEligibility({ ...ok, inServiceOrders: 3 })
    expect(inService.ok).toBe(false)
    if (!inService.ok) {
      expect(inService.error).toBe("Şubede serviste 3 iş emri var. Kapatmadan önce teslim edin ya da iptal edin.")
    }
    const appointments = evaluateBranchCloseEligibility({ ...ok, openAppointments: 5 })
    if (!appointments.ok) {
      expect(appointments.error).toBe("Şubede 5 açık randevu var. Kapatmadan önce iptal edin ya da tamamlayın.")
    }
    expect(BRANCH_CLOSE_ERRORS.in_service(1)).toContain("1 iş emri")
  })
})

describe("açık randevu sınırı İstanbul günü başıdır", () => {
  // 30 Kasım 2026 İstanbul 01:30 = 29 Kasım 22:30 UTC — UTC'de hâlâ "dün".
  const now = new Date("2026-11-29T22:30:00.000Z")
  const istanbulMidnight = new Date("2026-11-29T21:00:00.000Z")

  test("dünkü planlı randevu engellemez, bugünkü engeller, gelmiş araç her zaman engeller", () => {
    const yesterday = new Date("2026-11-29T20:59:00.000Z") // İstanbul 29 Kasım 23:59
    const today = new Date("2026-11-29T21:00:00.000Z") // İstanbul 30 Kasım 00:00
    expect(isOpenAppointment({ status: "scheduled", appointmentAt: yesterday }, now)).toBe(false)
    expect(isOpenAppointment({ status: "confirmed", appointmentAt: yesterday }, now)).toBe(false)
    expect(isOpenAppointment({ status: "scheduled", appointmentAt: today }, now)).toBe(true)
    expect(isOpenAppointment({ status: "confirmed", appointmentAt: today }, now)).toBe(true)
    expect(isOpenAppointment({ status: "arrived", appointmentAt: new Date("2026-10-01T09:00:00.000Z") }, now)).toBe(true)
    expect(isOpenAppointment({ status: "completed", appointmentAt: today }, now)).toBe(false)
    expect(isOpenAppointment({ status: "cancelled", appointmentAt: today }, now)).toBe(false)
    expect(isOpenAppointment({ status: "no_show", appointmentAt: today }, now)).toBe(false)
    expect(isOpenAppointment({ status: "converted", appointmentAt: today }, now)).toBe(false)
  })

  test("sorgu koşulu aynı sınırı kullanır", () => {
    expect(openAppointmentWhere(now)).toEqual({
      OR: [
        { status: "arrived" },
        { status: { in: ["scheduled", "confirmed"] }, appointmentAt: { gte: istanbulMidnight } },
      ],
    })
  })
})

describe("planBranchCloseUsers", () => {
  const at = (iso: string) => new Date(iso)

  test("e-postalı kullanıcı önce ana şubeye taşınır", () => {
    const plan = planBranchCloseUsers({
      branchId: "br",
      accountWorkshopId: "acc",
      users: [{ id: "u1", username: null, isActive: true }],
      otherMemberships: [
        { userId: "u1", workshopId: "br-2", role: "manager", createdAt: at("2026-01-01") },
        { userId: "u1", workshopId: "acc", role: "staff", createdAt: at("2026-06-01") },
      ],
    })
    expect(plan).toEqual({ repoint: [{ userId: "u1", workshopId: "acc", role: "staff" }], deactivate: [] })
  })

  test("kullanıcı adıyla giren kullanıcı hesap şubesinde aktif üyeliği olsa bile pasiflenir (#1192, R4)", () => {
    const plan = planBranchCloseUsers({
      branchId: "br",
      accountWorkshopId: "acc",
      users: [{ id: "u1", username: "usta", isActive: true }],
      otherMemberships: [{ userId: "u1", workshopId: "acc", role: "staff", createdAt: at("2026-01-01") }],
    })
    expect(plan).toEqual({ repoint: [], deactivate: ["u1"] })
  })

  test("ana şube üyeliği yoksa en eski diğer üyeliğe taşınır", () => {
    const plan = planBranchCloseUsers({
      branchId: "br",
      accountWorkshopId: "acc",
      users: [{ id: "u1", username: null, isActive: true }],
      otherMemberships: [
        { userId: "u1", workshopId: "br-3", role: "staff", createdAt: at("2026-05-01") },
        { userId: "u1", workshopId: "br-2", role: "manager", createdAt: at("2026-02-01") },
      ],
    })
    expect(plan.repoint).toEqual([{ userId: "u1", workshopId: "br-2", role: "manager" }])
  })

  test("kullanıcı adıyla giren ve yalnız bu şubeye ait kullanıcı pasiflenir; pasif olan atlanır", () => {
    const plan = planBranchCloseUsers({
      branchId: "br",
      accountWorkshopId: "acc",
      users: [
        { id: "tech", username: "ahmet", isActive: true },
        { id: "only", username: null, isActive: true },
        { id: "gone", username: null, isActive: false },
      ],
      otherMemberships: [
        { userId: "tech", workshopId: "acc", role: "technician", createdAt: at("2026-01-01") },
        { userId: "gone", workshopId: "acc", role: "staff", createdAt: at("2026-01-01") },
        { userId: "only", workshopId: "br", role: "staff", createdAt: at("2026-01-01") },
      ],
    })
    expect(plan).toEqual({ repoint: [], deactivate: ["tech", "only"] })
  })

  describe("ekip ve personel bağı (#1504)", () => {
    const base = { branchId: "br", accountWorkshopId: "acc" }
    const toAcc = [{ userId: "u1", workshopId: "acc", role: "staff" as const, createdAt: at("2026-01-01") }]

    test("kapanan şubenin ekibi ve personeli temizlenecek olarak işaretlenir", () => {
      const plan = planBranchCloseUsers({
        ...base,
        users: [
          {
            id: "u1",
            username: null,
            isActive: true,
            teamId: "t1",
            team: { workshopId: "br" },
            technicianId: "p1",
            technician: { workshopId: "br" },
          },
        ],
        otherMemberships: toAcc,
      })
      expect(plan.repoint).toEqual([
        { userId: "u1", workshopId: "acc", role: "staff", clearedTeamId: "t1", clearedTechnicianId: "p1" },
      ])
    })

    test("başka atölyedeki ekip ve personele dokunulmaz", () => {
      const plan = planBranchCloseUsers({
        ...base,
        users: [
          {
            id: "u1",
            username: null,
            isActive: true,
            teamId: "t1",
            team: { workshopId: "acc" },
            technicianId: "p1",
            technician: { workshopId: "acc" },
          },
        ],
        otherMemberships: toAcc,
      })
      expect(plan.repoint).toEqual([{ userId: "u1", workshopId: "acc", role: "staff" }])
    })

    test("yalnız ekip kapanan şubedeyse yalnız ekip temizlenir", () => {
      const plan = planBranchCloseUsers({
        ...base,
        users: [
          {
            id: "u1",
            username: null,
            isActive: true,
            teamId: "t1",
            team: { workshopId: "br" },
            technicianId: "p1",
            technician: { workshopId: "acc" },
          },
        ],
        otherMemberships: toAcc,
      })
      expect(plan.repoint).toEqual([{ userId: "u1", workshopId: "acc", role: "staff", clearedTeamId: "t1" }])
    })

    test("pasif kullanıcı taşınmaz, bağları korunur", () => {
      const plan = planBranchCloseUsers({
        ...base,
        users: [{ id: "u1", username: null, isActive: false, teamId: "t1", team: { workshopId: "br" } }],
        otherMemberships: toAcc,
      })
      expect(plan.repoint).toEqual([])
    })
  })
})

describe("planBranchCloseStaleLinks (#1504)", () => {
  const plan = (users: Parameters<typeof planBranchCloseStaleLinks>[0]["users"]) =>
    planBranchCloseStaleLinks({ branchId: "br", users })

  test("yalnız ekip, yalnız personel ve ikisi birden", () => {
    expect(
      plan([
        { id: "a", teamId: "t1", team: { workshopId: "br" } },
        { id: "b", technicianId: "p1", technician: { workshopId: "br" } },
        { id: "c", teamId: "t2", team: { workshopId: "br" }, technicianId: "p2", technician: { workshopId: "br" } },
      ]),
    ).toEqual([
      { userId: "a", clearedTeamId: "t1" },
      { userId: "b", clearedTechnicianId: "p1" },
      { userId: "c", clearedTeamId: "t2", clearedTechnicianId: "p2" },
    ])
  })

  test("yabancı atölyeye ait ya da boş bağ temizlenmez; karışıkta yalnız kapanan şubeninki", () => {
    expect(
      plan([
        { id: "x", teamId: "t", team: { workshopId: "acc" }, technicianId: "p", technician: { workshopId: "acc" } },
        { id: "y", teamId: null, team: null, technicianId: null, technician: null },
        { id: "z", teamId: "t", team: { workshopId: "acc" }, technicianId: "p", technician: { workshopId: "br" } },
      ]),
    ).toEqual([{ userId: "z", clearedTechnicianId: "p" }])
  })
})
