import { describe, expect, it, spyOn } from "bun:test"
import Anthropic from "@anthropic-ai/sdk"
import { z } from "zod"
import { OCR_PROVIDER_UNAVAILABLE_MESSAGE, ocrProviderErrorResponse, ocrUserErrorResponse } from "./provider-error"
import { OcrUserError } from "./user-error"

const creditBody = {
  type: "error",
  error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." },
  request_id: "req_test",
}

async function expectUnavailable(err: unknown) {
  const spy = spyOn(console, "error").mockImplementation(() => {})
  try {
    const res = ocrProviderErrorResponse(err, "test")
    expect(res).not.toBeNull()
    expect(res!.status).toBe(503)
    const text = await res!.text()
    const json = JSON.parse(text)
    expect(json.error).toBe(OCR_PROVIDER_UNAVAILABLE_MESSAGE)
    expect(json.code).toBe("ocr_provider_unavailable")
    expect(text.toLowerCase()).not.toContain("credit")
    expect(spy).toHaveBeenCalledTimes(1)
    expect(String(spy.mock.calls[0][0])).toContain("[OCR PROVIDER UNAVAILABLE] route=test")
  } finally {
    spy.mockRestore()
  }
}

describe("ocrProviderErrorResponse", () => {
  it("kredi bitti (400) -> 503", () =>
    expectUnavailable(Anthropic.APIError.generate(400, creditBody, undefined, new Headers())))
  it("BadRequestError örneği", () =>
    expectUnavailable(new Anthropic.BadRequestError(400, creditBody, undefined, new Headers())))
  it("RateLimitError", () =>
    expectUnavailable(new Anthropic.RateLimitError(429, { type: "error", error: { type: "rate_limit_error", message: "slow" } }, undefined, new Headers())))
  it("InternalServerError 529", () =>
    expectUnavailable(new Anthropic.InternalServerError(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }, undefined, new Headers())))
  it("APIConnectionError", () => expectUnavailable(new Anthropic.APIConnectionError({ message: "down" })))
  it("APIConnectionTimeoutError", () => expectUnavailable(new Anthropic.APIConnectionTimeoutError()))

  it("kendi Türkçe hatamız sağlayıcı hatası sayılmaz", () => {
    expect(ocrProviderErrorResponse(new Error("Claude ruhsat alanlarını oluşturamadı"), "test")).toBeNull()
  })
  it("ZodError null", () => {
    const result = z.string().safeParse(1)
    expect(result.success).toBe(false)
    expect(ocrProviderErrorResponse(result.error, "test")).toBeNull()
  })
})

describe("ocrUserErrorResponse", () => {
  it("OcrUserError mesajını ve durumunu olduğu gibi döner, loglamaz", async () => {
    const spy = spyOn(console, "error").mockImplementation(() => {})
    try {
      const res = ocrUserErrorResponse(new OcrUserError("Daha net bir fotoğraf deneyin.", 422))
      expect(res!.status).toBe(422)
      expect(await res!.json()).toEqual({ error: "Daha net bir fotoğraf deneyin." })
      expect(ocrUserErrorResponse(new OcrUserError("Çok büyük", 413))!.status).toBe(413)
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })

  it("sıradan Error ve sağlayıcı hatası için null döner (ham mesaj sızmaz)", () => {
    expect(ocrUserErrorResponse(new Error("iç ayrıntı"))).toBeNull()
    expect(ocrUserErrorResponse("x")).toBeNull()
  })
})
