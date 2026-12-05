import { describe, expect, test } from "bun:test"
import { filterReportNav } from "./report-nav"

const hrefs = (actor: Parameters<typeof filterReportNav>[0]) => filterReportNav(actor).map((i) => i.href)
const OTHERS = ["/reports/orders", "/reports/customers", "/reports/parts", "/reports/technicians"]

describe("filterReportNav (#1492)", () => {
  test("sahip, ekipsiz müdür ve kasa izinli ekip Tahsilatlar sekmesini görür", () => {
    expect(hrefs({ role: "owner" })).toContain("/reports/collections")
    expect(hrefs({ role: "manager" })).toContain("/reports/collections")
    expect(hrefs({ role: "manager", teamPermissions: ["cashbox.manage"] })).toContain("/reports/collections")
  })
  test("kasa izni olmayan ekip ve kimliksiz kullanıcı göremez, diğer raporlar kalır", () => {
    expect(hrefs({ role: "manager", teamPermissions: ["records.create"] })).toEqual(OTHERS)
    expect(hrefs(null)).toEqual(OTHERS)
  })
})
