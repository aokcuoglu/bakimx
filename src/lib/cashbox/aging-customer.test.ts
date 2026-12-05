import { describe, expect, test } from "bun:test"
import { customerDisplayName } from "@/lib/format"
import { agingCustomerEntry, type AgingCustomerSource } from "./aging-customer"

const base: AgingCustomerSource = {
  id: "c1", type: "individual", firstName: null, lastName: null, fullName: null,
  companyName: null, contactName: null, phone: "0555",
}

describe("agingCustomerEntry", () => {
  const cases: Array<[string, Partial<AgingCustomerSource>, string]> = [
    ["bireysel fullName", { fullName: "Ali Veli" }, "Ali Veli"],
    ["bireysel ad+soyad", { firstName: "Ali", lastName: "Veli" }, "Ali Veli"],
    ["kurumsal companyName", { type: "corporate", companyName: "Acme", contactName: "Ayşe" }, "Acme"],
    ["kurumsal contactName", { type: "corporate", contactName: "Ayşe" }, "Ayşe"],
    ["kurumsal boş", { type: "corporate" }, "Kurumsal Müşteri"],
    ["bireysel boş", {}, "Müşteri"],
  ]
  for (const [label, patch, expected] of cases) {
    test(label, () => {
      const cust = { ...base, ...patch }
      const e = agingCustomerEntry(cust, 100)
      expect(e.name).toBe(expected)
      expect(e.name).toBe(customerDisplayName(cust))
      expect(e).toMatchObject({ id: "c1", phone: "0555", amount: 100 })
    })
  }
})
