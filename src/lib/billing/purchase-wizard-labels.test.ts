import { describe, expect, test } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { PurchaseWizard } from "@/components/billing/purchase-wizard"
import { CardFormFields } from "@/components/billing/card-form-fields"

const havale = {
  bankName: "Banka",
  iban: "TR000000000000000000000000",
  accountHolder: "Hesap",
} as Parameters<typeof PurchaseWizard>[0]["havale"]

function tags(html: string, re: RegExp): string[] {
  return html.match(re) ?? []
}

function attr(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]
}

/** Görünür kontrollerin (gizli girdi hariç) her biri bir <label for> ile bağlı olmalı. */
function expectControlsLabelled(html: string, expected: string[]) {
  const labels = new Map<string, string>()
  for (const m of html.matchAll(/<label[^>]*\sfor="([^"]+)"[^>]*>([\s\S]*?)<\/label>/g)) {
    labels.set(m[1], m[2].replace(/<[^>]+>/g, "").trim())
  }
  const controls = [
    ...tags(html, /<input\b[^>]*>/g).filter((t) => attr(t, "type") !== "hidden"),
    ...tags(html, /<textarea\b[^>]*>/g),
    ...tags(html, /<button\b[^>]*role="combobox"[^>]*>/g),
  ]
  const bound = controls.map((c) => {
    const id = attr(c, "id")
    return id ? labels.get(id) : undefined
  })
  expect(bound.every(Boolean)).toBe(true)
  expect(bound).toEqual(expected)
}

describe("satın alma sihirbazı etiket bağı (#1317)", () => {
  test("fatura bilgisi adımı: her alan etiketine bağlı", () => {
    const html = renderToStaticMarkup(createElement(PurchaseWizard, { havale, initialStep: 1 }))
    expectControlsLabelled(html, ["Fatura ünvanı", "Vergi / TC no", "Vergi dairesi (ops.)"])
  })

  test("özet adımı: ödeme yöntemi grubu görünür etikete bağlı", () => {
    const html = renderToStaticMarkup(createElement(PurchaseWizard, { havale, initialStep: 2 }))
    const labelId = html.match(/<label[^>]*id="([^"]+)"[^>]*>Ödeme yöntemi<\/label>/)?.[1]
    expect(labelId).toBeTruthy()
    expect(html).toContain(`aria-labelledby="${labelId}"`)
  })

  test("kart formu (varsayılan): alanlar etiketine bağlı", () => {
    const html = renderToStaticMarkup(
      createElement(CardFormFields, { action: "/x", hidden: {}, submitLabel: "Öde", submittingLabel: "..." }),
    )
    expectControlsLabelled(html, ["Kart üzerindeki isim", "Kart numarası", "CVV", "Ay", "Yıl"])
  })

  test("kart formu (attio): isim alanı etikete bağlı", () => {
    const html = renderToStaticMarkup(
      createElement(CardFormFields, {
        action: "/x",
        hidden: {},
        submitLabel: "Öde",
        submittingLabel: "...",
        presentation: "attio",
      }),
    )
    const label = html.match(/<label[^>]*\sfor="([^"]+)"[^>]*>Ödeme bilgileri \(zorunlu\)<\/label>/)
    expect(label).toBeTruthy()
    expect(html).toContain(`id="${label![1]}"`)
  })
})
