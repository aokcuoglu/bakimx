import { describe, expect, test } from "bun:test"
import { readRegistrationConfirmResponse, readRegistrationOcrResponse, REGISTRATION_READ_FAILED_MESSAGE } from "./registration-capture-responses"

const INVALID = "Sunucudan geçersiz yanıt alındı"
const f = (value: string, confidence?: number) => ({ value, confidence })

const ocrBody = {
  result: {
    plate: f("34ABC123", 0.9), vin: f(""), ownerName: f("Ali"), ownerSurname: f("Veli"),
    brand: f("Ford"), model: f("Focus"), vehicleType: f("OTOMOBİL"), modelYear: f("2015"),
    engineNo: f("E1"), registrationDate: f("01.01.2016"),
    commercialName: f("FOCUS 1.6"), fuelType: f("BENZİN"),
  },
  ocrLogId: "log1",
  provider: "mock",
}

const html = () => new Response("<html>x</html>", { status: 502, headers: { "content-type": "text/html" } })
const notJson = () => new Response("not-json", { status: 200, headers: { "content-type": "application/json" } })

describe("readRegistrationOcrResponse", () => {
  test("429 fair-use message is returned verbatim", async () => {
    const res = Response.json({ error: "Aylık ruhsat okuma hakkınız doldu.", code: "ocr_fair_use_exceeded" }, { status: 429 })
    await expect(readRegistrationOcrResponse(res)).rejects.toThrow("Aylık ruhsat okuma hakkınız doldu.")
  })

  test("error without text uses the fallback", async () => {
    await expect(readRegistrationOcrResponse(Response.json({}, { status: 500 }))).rejects.toThrow(REGISTRATION_READ_FAILED_MESSAGE)
  })

  test.each([html, notJson])("malformed responses give the invalid-response text", async (make) => {
    await expect(readRegistrationOcrResponse(make())).rejects.toThrow(INVALID)
  })

  test("valid response keeps technical fields on the loose result", async () => {
    const data = await readRegistrationOcrResponse(Response.json({ ...ocrBody, notice: "n" }))
    expect(data.ocrLogId).toBe("log1")
    expect(data.notice).toBe("n")
    expect(data.result.plate.value).toBe("34ABC123")
    expect(data.result.commercialName).toEqual({ value: "FOCUS 1.6", confidence: undefined })
  })

  test("null confidence is normalised", async () => {
    const body = { ...ocrBody, result: { ...ocrBody.result, plate: { value: "34", confidence: null } } }
    expect((await readRegistrationOcrResponse(Response.json(body))).result.plate.confidence).toBeUndefined()
  })

  test("missing or null fields are accepted (billed read must not turn invalid)", async () => {
    const { plate: _plate, vin: _vin, ...rest } = ocrBody.result
    const data = await readRegistrationOcrResponse(Response.json({ ...ocrBody, result: { ...rest, brand: null, model: { value: null } } }))
    expect(data.result.plate).toBeUndefined()
    expect(data.ocrLogId).toBe("log1")
  })

  test("wrong field type or missing ocrLogId is rejected", async () => {
    const bad = { ...ocrBody, result: { ...ocrBody.result, plate: { value: 5 } } }
    await expect(readRegistrationOcrResponse(Response.json(bad))).rejects.toThrow(INVALID)
    const { ocrLogId: _id, ...noId } = ocrBody
    await expect(readRegistrationOcrResponse(Response.json(noId))).rejects.toThrow(INVALID)
  })
})

describe("readRegistrationConfirmResponse", () => {
  const ok = {
    customerId: "c", vehicleId: "v", customerCreated: true, vehicleCreated: true, vehicleCustomerChanged: false,
    customerName: "Ali Veli", vehicleLabel: "34ABC123", intakeUrl: "/orders/new",
  }

  test("parses with and without warnings", async () => {
    expect((await readRegistrationConfirmResponse(Response.json(ok))).warnings).toBeUndefined()
    expect((await readRegistrationConfirmResponse(Response.json({ ...ok, warnings: ["w"], catalogLinked: true }))).warnings).toEqual(["w"])
  })

  test("server error text is surfaced, fallback otherwise", async () => {
    await expect(readRegistrationConfirmResponse(Response.json({ error: "Plaka alanı zorunludur" }, { status: 400 }))).rejects.toThrow("Plaka alanı zorunludur")
    await expect(readRegistrationConfirmResponse(Response.json({}, { status: 500 }))).rejects.toThrow("Kayıt sırasında hata oluştu")
  })

  test.each([html, notJson])("malformed responses give the invalid-response text", async (make) => {
    await expect(readRegistrationConfirmResponse(make())).rejects.toThrow(INVALID)
  })
})

describe("smart-capture-registration source contract", () => {
  test("uses the typed readers and never reads raw JSON or the raw error message", async () => {
    const source = await Bun.file(new URL("../../components/intake/smart-capture-registration.tsx", import.meta.url)).text()
    expect(source).not.toContain("res.json()")
    expect(source).not.toContain("branchFetchErrorMessage")
    expect(source).toContain("readRegistrationOcrResponse(res)")
    expect(source).toContain("readRegistrationConfirmResponse(res)")
  })
})
