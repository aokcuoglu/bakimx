import { describe, expect, test } from "bun:test"
import { z } from "zod"
import { BRANCH_CLOSED_SESSION_MESSAGE, BranchClosedError } from "@/lib/branches/branch-open"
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

  test("kapalı-şube yazma kapısı iletisi korunur (#1380)", () => {
    const err = new BranchClosedError()
    expect(userErrorMessage(err, FALLBACK)).toBe(err.message)
  })

  test("sunucu tarafı bilinçli hatalar (#1380): stok, yetki, hasar fotoğrafı mesajı geçer", async () => {
    const { reserveStockInTx } = await import("@/lib/parts/stock-movement")
    const { assertCanManageTeam, assertCanAssignRole } = await import("@/lib/rbac")
    const { InvalidDamagePhotoError } = await import("@/lib/intake/damage")
    const tx = { partStockItem: { findFirst: async () => ({ id: "p", name: "Yağ filtresi", stockQty: 1 }) } }
    const reserve = (t: unknown) =>
      reserveStockInTx(t as Parameters<typeof reserveStockInTx>[0], "w", "p", 3, "work_order", "s", "u")
    const stock = await reserve(tx).catch((e: unknown) => e)
    expect(userErrorMessage(stock, FALLBACK)).toBe("Yetersiz stok: Yağ filtresi. Mevcut: 1, İhtiyaç: 3")
    const missing = await reserve({ partStockItem: { findFirst: async () => null } }).catch((e: unknown) => e)
    expect(userErrorMessage(missing, FALLBACK)).toBe("Parça bulunamadı veya pasif")
    let denied: unknown
    try { assertCanManageTeam({ role: "cirak" } as Parameters<typeof assertCanManageTeam>[0]) } catch (e) { denied = e }
    expect(userErrorMessage(denied, FALLBACK)).toBe("Bu işlem için yetkiniz yok.")
    let escalate: unknown
    try { assertCanAssignRole("manager", "owner") } catch (e) { escalate = e }
    expect(userErrorMessage(escalate, FALLBACK)).toBe("Kendinizden yüksek bir rol atayamazsınız.")
    expect(userErrorMessage(new InvalidDamagePhotoError("Fotoğraf kaldırılmış"), FALLBACK)).toBe("Fotoğraf kaldırılmış")
  })

  test("Prisma/S3 türü teknik hata yedek metne düşer (#1380)", () => {
    expect(userErrorMessage(new Error("Invalid `prisma.serviceOrderItem.create()` invocation"), "Kalem eklenemedi")).toBe("Kalem eklenemedi")
    expect(userErrorMessage(new Error("S3 depolama yapılandırması eksik: S3_ENDPOINT"), "Dosya yükleme hatası")).toBe("Dosya yükleme hatası")
  })
})
