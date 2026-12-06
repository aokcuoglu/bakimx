import { describe, expect, test } from "bun:test"
import { STALE_BRANCH_LINK_QUERY, selectStaleBranchLinks, type StaleBranchLinkRow } from "./stale-branch-link-drift"

const closed = { closedAt: new Date("2026-01-01") }
const open = { closedAt: null }
const row = (over: Partial<StaleBranchLinkRow>): StaleBranchLinkRow => ({
  id: "u1",
  workshopId: "home",
  isActive: true,
  teamId: null,
  team: null,
  technicianId: null,
  technician: null,
  ...over,
})

describe("selectStaleBranchLinks (#1512)", () => {
  test("kapalı şubeye ait ekip bağı + başka atölyedeki kullanıcı = bayat", () => {
    const r = row({ teamId: "t1", team: { workshopId: "b1", workshop: closed } })
    expect(selectStaleBranchLinks([r])).toEqual({ teams: [{ userId: "u1", userWorkshopId: "home", isActive: true, teamId: "t1", branchId: "b1" }], technicians: [] })
  })

  test("kapalı şubeye ait personel bağı bayat sayılır", () => {
    const r = row({ technicianId: "p1", technician: { workshopId: "b1", workshop: closed } })
    expect(selectStaleBranchLinks([r])).toEqual({ teams: [], technicians: [{ userId: "u1", userWorkshopId: "home", isActive: true, technicianId: "p1", branchId: "b1" }] })
  })

  test("açık şube ya da kullanıcının kendi (kapalı) atölyesi bayat değildir", () => {
    expect(selectStaleBranchLinks([row({ teamId: "t1", team: { workshopId: "b1", workshop: open } })])).toEqual({ teams: [], technicians: [] })
    expect(selectStaleBranchLinks([row({ workshopId: "b1", teamId: "t1", team: { workshopId: "b1", workshop: closed } })])).toEqual({
      teams: [],
      technicians: [],
    })
  })

  test("bağsız kullanıcı atlanır; sorgu kapalı şubeyle sınırlı", () => {
    expect(selectStaleBranchLinks([row({})])).toEqual({ teams: [], technicians: [] })
    const [byTeam, byTechnician] = STALE_BRANCH_LINK_QUERY.where.OR
    expect(byTeam.team.workshop.closedAt).toEqual({ not: null })
    expect(byTechnician.technician.workshop.closedAt).toEqual({ not: null })
  })
})
