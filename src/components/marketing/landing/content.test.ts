import { expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { DAY_CARDS, FEATURE_TILES, HERO, LANDING_FAQ, MOVE, NAV, PRICE, PRICE_ADDONS } from "./content"
import { SERVICE_PACKAGE } from "@/lib/plans-catalog"

const PUBLIC = join(import.meta.dir, "..", "..", "..", "..", "public")

test("fiyat metni tek paket ve ek ücret vaadi yok (spec §6.1)", () => {
  expect(PRICE.amount).toBe("₺1.499")
  expect(PRICE.unit).toBe("/ ay, KDV dahil")
  expect(PRICE.monthlyPriceTry).toBe(1499)
  expect(PRICE.subtitle).toBe("Servisinizin günlük işi için gereken her şey dahil. Kademeli paket, gizli ücret yok.")
  // #782: plaka okuma pakete dahil, ruhsat OCR ek özellik — pakette vaat edilmez.
  expect(PRICE.items[1]).toBe("Plaka okuma ile hızlı araç kabul")
  expect(JSON.stringify(PRICE.items).toLocaleLowerCase("tr-TR")).not.toContain("ruhsat")
  expect(DAY_CARDS[0].text).not.toContain("ruhsat")
  // #830: parça sorgulama pakete dahil değil; kart stoktan parça eklemeyi
  // anlatır, şaseden sorgulamayı ek özellik olarak söyler, OEM araması vaat
  // etmez. Etiket "Stok ve tedarikçiler" kutucuğuyla çakışmaz.
  expect(DAY_CARDS[1].label).toBe("Parça Ekleme")
  expect(DAY_CARDS[1].text).toBe("Parçayı stoğunuzdan seçip iş emrine ekleyin, stok kendiliğinden düşsün. Şaseden parça sorgulama ek özelliktir.")
  expect(DAY_CARDS[1].text).toContain("ek özellik")
  expect(DAY_CARDS[1].text).not.toContain("OEM")
  expect(FEATURE_TILES.map((tile) => tile.title)).not.toContain(DAY_CARDS[1].label)
  expect(PRICE.monthlyPriceTry).toBe(SERVICE_PACKAGE.monthlyPrice)
  expect(PRICE.amount).toBe(`₺${SERVICE_PACKAGE.monthlyPrice.toLocaleString("tr-TR")}`)
  const all = JSON.stringify({ PRICE, LANDING_FAQ })
  expect(all).not.toContain("Ek modül")
  expect(all).not.toContain("bütün özellikler")
})

test("SSS kaynaktaki beş soru, ilk cevap revize", () => {
  expect(LANDING_FAQ.map((item) => item.question)).toEqual([
    "Fiyata neler dahil?",
    "Müşteriye WhatsApp'tan ne gönderiliyor?",
    "Ekibim de kullanabilir mi?",
    "e-Fatura kesebilir miyim?",
    "Hangi cihazlarda çalışır?",
  ])
  expect(LANDING_FAQ[0].answer).toContain("uygulama içinden ayrıca alabilirsiniz")
  expect(LANDING_FAQ[3].answer).toContain("ek özellik")
})

test("kaynak metinler birebir", () => {
  expect(HERO.title).toEqual(["Oto servisinizi", "telefonunuzdan yönetin."])
  expect(HERO.subtitle).toBe("Araç kabul, parça takibi, stok, kasa ve randevu. Hepsi cebinizde.")
  expect(MOVE.steps).toHaveLength(3)
  expect(FEATURE_TILES.map((tile) => tile.title)).toEqual([
    "Araç geçmişi", "Açık hesaplar", "Randevu takvimi", "Bakım hatırlatma", "Stok ve tedarikçiler", "Ekip ve yetkiler",
  ])
  expect(NAV.map((item) => item.id)).toEqual(["nasil", "ozellikler", "fiyat", "sorular"])
})

test("görseller public/landing/esantral altında mevcut", () => {
  for (const card of DAY_CARDS) expect(existsSync(join(PUBLIC, card.img))).toBe(true)
  expect(existsSync(join(PUBLIC, HERO.image.src))).toBe(true)
})

test("ek özellik başlık metni rakam ve fiyat taşımaz; fiyatlar katalogdan gelir (#1054)", () => {
  const text = JSON.stringify(PRICE_ADDONS)
  expect(text).not.toMatch(/\d/)
  expect(text).not.toContain("₺")
})
