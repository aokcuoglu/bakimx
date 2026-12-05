import { expect, test } from "bun:test"
import { orderQuickActions } from "./quick-actions"

test("açık emirde dört hızlı buton, sabit sırada", () => {
  expect(orderQuickActions({ orderLocked: false, canCashbox: true, canCollect: true, collectionsLocked: false })).toEqual([
    "parca",
    "iscilik",
    "foto",
    "tahsilat",
  ])
})

test("teslim edilmiş emirde yalnız tahsilat kalır (teslim sonrası ödeme)", () => {
  expect(orderQuickActions({ orderLocked: true, canCashbox: true, canCollect: true, collectionsLocked: false })).toEqual(["tahsilat"])
})

test("kasa özelliği kapalıysa tahsilat butonu yok", () => {
  expect(orderQuickActions({ orderLocked: false, canCashbox: false, canCollect: true, collectionsLocked: false })).toEqual([
    "parca",
    "iscilik",
    "foto",
  ])
})

test("iptal / tahsilatı kapanmış emirde hiçbir buton yok", () => {
  expect(orderQuickActions({ orderLocked: true, canCashbox: true, canCollect: true, collectionsLocked: true })).toEqual([])
})

test("kasa izni (cashbox.manage) yoksa tahsilat butonu yok (#1492)", () => {
  expect(orderQuickActions({ orderLocked: false, canCashbox: true, canCollect: false, collectionsLocked: false })).toEqual([
    "parca",
    "iscilik",
    "foto",
  ])
})
