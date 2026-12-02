import { describe, expect, test } from "bun:test"
import { z } from "zod"
import { BRANCH_CLOSED_SESSION_MESSAGE } from "@/lib/branches/branch-open"
import { ScanError } from "@/lib/ocr/scan-client"
import { SupplierResponseError } from "@/lib/parts/supplier-price-responses"
import { UserFacingError, userErrorMessage } from "./user-error"

const FALLBACK = "Bir hata oluştu"

describe("userErrorMessage (#1354)", () => {
  test("yabancı hatalar yedek metne düşer, ham mesaj sızmaz", () => {
    const zodError = z.object({ a: z.string() }).safeParse({}).error
    const foreign: unknown[] = [
      new Error("Failed to fetch"),
      new TypeError("NetworkError when attempting to fetch resource."),
      new SyntaxError("Unexpected token < in JSON at position 0"),
      zodError,
      "düz dize",
      null,
      undefined,
      new UserFacingError(""),
      new UserFacingError("   "),
    ]
    for (const err of foreign) expect(userErrorMessage(err, FALLBACK)).toBe(FALLBACK)
  })

  test("bilinçli mesajlar olduğu gibi geçer", () => {
    expect(userErrorMessage(new UserFacingError("Görsel okunamadı"), FALLBACK)).toBe("Görsel okunamadı")
    expect(userErrorMessage(new ScanError("Bu ay hakkınız doldu.", "ocr_fair_use_exceeded"), FALLBACK)).toBe("Bu ay hakkınız doldu.")
    expect(userErrorMessage(new SupplierResponseError("Fiyat değişti.", "PRICE_CHANGED"), FALLBACK)).toBe("Fiyat değişti.")
  })

  test("kapalı-şube kurtarma mesajı korunur", () => {
    expect(userErrorMessage(new Error(BRANCH_CLOSED_SESSION_MESSAGE), FALLBACK)).toBe(BRANCH_CLOSED_SESSION_MESSAGE)
  })
})
