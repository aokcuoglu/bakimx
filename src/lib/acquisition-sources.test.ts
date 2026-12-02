import { describe, expect, test } from "bun:test"
import { registerSchema } from "@/lib/validations/auth"
import { normalizeAcquisitionAdvisorId } from "@/lib/acquisition-sources"

const validRegisterPayload = { email: "a@b.com", password: "password1", firstName: "A", lastName: "B", workshopName: "AB", phone: "1234567890", city: "İstanbul", address: "Adres", taxNumber: "1234567890", invoiceTitle: "AB", kvkkConsent: true }

describe("workshop acquisition source contract", () => {
  test("valid source values are accepted and omitted source defaults to unknown", () => {
    const result = registerSchema.safeParse(validRegisterPayload)
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.acquisitionSource).toBe("unknown")
  })

  test("invalid source is rejected", () => {
    const result = registerSchema.safeParse({ ...validRegisterPayload, acquisitionSource: "not-a-source" })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path.join("."))).toEqual(["acquisitionSource"])
    }
  })

  test("representative assignment is normalized independently from acquisition source", () => {
    expect(normalizeAcquisitionAdvisorId(" advisor-1 ")).toBe("advisor-1")
    expect(normalizeAcquisitionAdvisorId("")).toBeNull()
    expect(normalizeAcquisitionAdvisorId(undefined)).toBeNull()
  })
})
