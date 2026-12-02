import { describe, expect, test } from "bun:test"
import {
  canReplaceItemIdentity,
  MULTI_IDENTITY_ERROR,
  NON_PART_REPLACE_ERROR,
  PURCHASE_REPLACE_ERROR,
  replacementIdentityError,
  replacementStockMoves,
  SOURCE_MISMATCH_ERROR,
} from "./item-replace"

describe("canReplaceItemIdentity (#1339)", () => {
  test("serbest, stok ve katalog parça kalemi değiştirilebilir", () => {
    for (const source of [null, "manual", "catalog", "bakimx", "getirbakim"]) {
      expect(canReplaceItemIdentity({ type: "part", source, hasExternalProcurement: false })).toEqual({ ok: true })
    }
  })

  test("dış alım kalemi reddedilir", () => {
    expect(canReplaceItemIdentity({ type: "part", source: "purchase", hasExternalProcurement: false })).toEqual({
      ok: false,
      reason: PURCHASE_REPLACE_ERROR,
    })
  })

  test("dış tedarik satırına bağlı kalem kaynağı ne olursa olsun reddedilir", () => {
    expect(canReplaceItemIdentity({ type: "part", source: "manual", hasExternalProcurement: true })).toEqual({
      ok: false,
      reason: PURCHASE_REPLACE_ERROR,
    })
  })

  test("işçilik ve dış işçilik kalemi reddedilir", () => {
    for (const type of ["labor", "external_labor"]) {
      expect(canReplaceItemIdentity({ type, source: null, hasExternalProcurement: false })).toEqual({
        ok: false,
        reason: NON_PART_REPLACE_ERROR,
      })
    }
  })
})

describe("replacementIdentityError", () => {
  const none = { partId: null, bakimxProductId: null, getirbakimProductId: null, tecdocArticleId: null }

  test("tek kaynak, uyuşan etiketle kabul edilir", () => {
    expect(replacementIdentityError("manual", none)).toBeNull()
    expect(replacementIdentityError("catalog", none)).toBeNull()
    expect(replacementIdentityError("manual", { ...none, partId: "p1" })).toBeNull()
    expect(replacementIdentityError("catalog", { ...none, tecdocArticleId: 42 })).toBeNull()
    expect(replacementIdentityError("bakimx", { ...none, bakimxProductId: "b1" })).toBeNull()
    expect(replacementIdentityError("getirbakim", { ...none, getirbakimProductId: "g1" })).toBeNull()
  })

  test("iki kaynak birden reddedilir", () => {
    expect(replacementIdentityError("manual", { ...none, partId: "p1", bakimxProductId: "b1" })).toBe(
      MULTI_IDENTITY_ERROR,
    )
    expect(replacementIdentityError("catalog", { ...none, getirbakimProductId: "g1", tecdocArticleId: 7 })).toBe(
      MULTI_IDENTITY_ERROR,
    )
  })

  test("etiket bağla uyuşmazsa reddedilir", () => {
    expect(replacementIdentityError("bakimx", none)).toBe(SOURCE_MISMATCH_ERROR)
    expect(replacementIdentityError("getirbakim", { ...none, partId: "p1" })).toBe(SOURCE_MISMATCH_ERROR)
    expect(replacementIdentityError("catalog", { ...none, partId: "p1" })).toBe(SOURCE_MISMATCH_ERROR)
    expect(replacementIdentityError("manual", { ...none, bakimxProductId: "b1" })).toBe(SOURCE_MISMATCH_ERROR)
  })
})

describe("replacementStockMoves", () => {
  test("aynı kart → yalnız miktar farkı", () => {
    expect(replacementStockMoves({ oldPartId: "A", newPartId: "A", oldQty: 2, newQty: 5 })).toEqual([
      { direction: "reserve", partId: "A", amount: 3 },
    ])
    expect(replacementStockMoves({ oldPartId: "A", newPartId: "A", oldQty: 5, newQty: 2 })).toEqual([
      { direction: "return", partId: "A", amount: 3 },
    ])
    expect(replacementStockMoves({ oldPartId: "A", newPartId: "A", oldQty: 2, newQty: 2 })).toEqual([])
  })

  test("A → B: önce eski kartın tamamı iade, sonra yeni kartın tamamı ayrılır", () => {
    expect(replacementStockMoves({ oldPartId: "A", newPartId: "B", oldQty: 2, newQty: 3 })).toEqual([
      { direction: "return", partId: "A", amount: 2 },
      { direction: "reserve", partId: "B", amount: 3 },
    ])
  })

  test("kart → kartsız (katalog/BakımX/GetirBakım): yalnız iade", () => {
    expect(replacementStockMoves({ oldPartId: "A", newPartId: null, oldQty: 4, newQty: 4 })).toEqual([
      { direction: "return", partId: "A", amount: 4 },
    ])
  })

  test("kartsız → kart: yalnız ayırma", () => {
    expect(replacementStockMoves({ oldPartId: null, newPartId: "B", oldQty: 1, newQty: 2 })).toEqual([
      { direction: "reserve", partId: "B", amount: 2 },
    ])
  })

  test("iki tarafta da kart yoksa hareket yok", () => {
    expect(replacementStockMoves({ oldPartId: null, newPartId: null, oldQty: 1, newQty: 3 })).toEqual([])
  })
})
