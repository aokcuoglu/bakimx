import { expect, test } from "bun:test";
import { FAQ_ITEMS } from "./faq-data";
import { getPublicAddonOffers } from "./plans-catalog";

test("FAQ_ITEMS doludur ve her öğe soru+cevap içerir", () => {
  expect(FAQ_ITEMS.length).toBeGreaterThanOrEqual(8);
  for (const item of FAQ_ITEMS) {
    expect(item.question.trim().length).toBeGreaterThan(0);
    expect(item.answer.trim().length).toBeGreaterThan(0);
  }
});

test("SSS ek özellik durumunu güncel anlatır, fiyat yazmaz (#1054)", () => {
  const all = FAQ_ITEMS.map((item) => item.answer).join(" ")
  expect(all).not.toContain("yakında uygulama içinden ayrıca alınabilecek")
  expect(all).toContain("AI danışmanı ve e-Fatura yakında")
  for (const offer of getPublicAddonOffers()) expect(all).not.toContain(offer.monthlyLabel ?? "\u0000")
  const soon = all.split(/(?<=[.!])\s/).find((sentence) => sentence.includes("yakında")) ?? ""
  for (const offer of getPublicAddonOffers().filter((o) => !o.live)) expect(soon).toContain(offer.name)
})

test("fiyat cevabı tek paketi anlatır ve satıştan kalkan paketleri anmaz (#782)", () => {
  const pricing = FAQ_ITEMS.find((item) => item.question === "Fiyatlandırma nasıl çalışıyor?")
  expect(pricing?.answer).toContain("Servis Paketi")
  expect(pricing?.answer).toContain("₺1.499")
  expect(pricing?.answer).toContain("₺14.990")
  const all = FAQ_ITEMS.map((item) => item.answer).join(" ")
  expect(all).not.toMatch(/\bLite\b|Profesyonel|Premium/)
});
