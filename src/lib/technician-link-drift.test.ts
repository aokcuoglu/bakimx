import { describe, expect, test } from "bun:test"
import { TECHNICIAN_LINK_QUERY, selectTechnicianLinkIssues, type TechnicianLinkRow } from "./technician-link-drift"

const row = (over: Partial<TechnicianLinkRow>): TechnicianLinkRow => ({
  id: "u1",
  workshopId: "w1",
  technicianId: "t1",
  technician: { workshopId: "w1" },
  ...over,
})

describe("selectTechnicianLinkIssues (#1500)", () => {
  test("temiz veri sorun üretmez", () => {
    expect(selectTechnicianLinkIssues([row({}), row({ id: "u2", technicianId: "t2", technician: { workshopId: "w1" } })])).toEqual({
      duplicates: [],
      crossWorkshop: [],
    })
  })

  test("aynı Technician'a bağlı iki kullanıcı çift bağ olarak gruplanır", () => {
    const { duplicates } = selectTechnicianLinkIssues([row({ id: "u1" }), row({ id: "u2" }), row({ id: "u3", technicianId: "t9" })])
    expect(duplicates).toEqual([{ technicianId: "t1", userIds: ["u1", "u2"] }])
  })

  test("atölye dışı bağ ayrı listelenir; bağsız kullanıcı atlanır", () => {
    const { crossWorkshop, duplicates } = selectTechnicianLinkIssues([
      row({ id: "u1", technician: { workshopId: "w2" } }),
      row({ id: "u2", technicianId: null, technician: null }),
    ])
    expect(duplicates).toEqual([])
    expect(crossWorkshop).toEqual([{ userId: "u1", userWorkshopId: "w1", technicianId: "t1", technicianWorkshopId: "w2" }])
  })

  test("sorgu yalnız kimlik alanlarını seçer (ad/e-posta/telefon yok)", () => {
    expect(Object.keys(TECHNICIAN_LINK_QUERY.select).sort()).toEqual(["id", "technician", "technicianId", "workshopId"])
  })
})
