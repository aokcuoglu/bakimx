import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * #1070 — Ofis iş emri sayfasında "Parça ekle" Dış Alım yolunu da sunar.
 * Yol yalnız sunucunun hesapladığı `canPurchase` (procurement eklentisi +
 * `parts.purchase` yetkisi) doğruysa görünür; kaydı teknisyen ekranıyla aynı
 * `PurchaseFormSheet` / `addPurchaseItemAction` yapar.
 */

const read = (rel: string) => readFileSync(join(import.meta.dir, rel), "utf8")
const grid = read("parts-labor-grid.tsx")
const panel = read("order-management-panel.tsx")
const detail = read("work-order-detail.tsx")
const page = readFileSync(join(process.cwd(), "src/app/(app)/orders/[id]/page.tsx"), "utf8")

describe("ofis Dış Alım parça (#1070)", () => {
  test("sayfa canPurchase'ı eklenti + yetkiden hesaplar, tedarikçileri yalnız o zaman yükler", () => {
    expect(page).toContain('enabledFeatures.includes("procurement") && actorCan(user, "parts.purchase")')
    expect(page).toMatch(/canPurchase\s*\?\s*await prisma\.supplier\.findMany/)
    expect(page).toContain("workshopId")
    expect(page).toContain("canPurchase={canPurchase}")
  })

  test("detay, yetki yoksa satın alma bağlamını null geçer", () => {
    expect(detail).toMatch(/purchaseContext: PurchaseAddContext \| null = canPurchase\s*\?/)
    expect(detail).toContain("purchase={purchaseContext}")
  })

  test("Parça ekle diyaloğunda Stok / Dış Alım geçişi yalnız satın alma bağlamı varken çizilir", () => {
    expect(grid).toContain("const canAddPurchase = purchase != null && orderId != null && vehicle != null && !locked")
    expect(grid).toContain("canAddPurchase && (")
    expect(grid).toContain("options={PART_MODE_OPTIONS}")
    expect(grid).toContain('setAddingType("dis_alim")')
  })

  test("Dış Alım formu teknisyenle ortak PurchaseFormSheet'tir ve odağı açana döndürür", () => {
    const sheet = grid.slice(grid.indexOf('addingType === "dis_alim" && ('))
    expect(sheet).toContain("<PurchaseFormSheet")
    expect(sheet).toContain("onCloseAutoFocus={handlePurchaseCloseAutoFocus}")
    const purchaseClose = grid.slice(grid.indexOf("const handlePurchaseCloseAutoFocus"), grid.indexOf("const closePurchase"))
    expect(purchaseClose).toContain("onAddDialogCloseAutoFocus?.(event)")
    // Geçişte kapanan ekleme diyaloğu tek kullanımlık açıcıyı tüketmez.
    expect(grid).toMatch(/if \(addingType === "dis_alim"\) \{ event\.preventDefault\(\); return \}/)
  })

  // #1091 — Parça Ekle'nin kip geçişinden açılan Dış Alım'da İptal formu kapatmaz,
  // Parça Ekle'ye geri döner; ✕ / Escape / Kaydet hepsini kapatır. "+" menüsünden
  // doğrudan açılan formda dönülecek yer yoktur, İptal yine kapatır.
  test("Dış Alım'da İptal yalnız kip geçişinden açıldıysa Parça Ekle'ye döner", () => {
    const toggle = grid.slice(grid.indexOf("options={PART_MODE_OPTIONS}"), grid.indexOf("<UnifiedPartComposer"))
    expect(toggle).toContain("setPurchaseFromParts(true)")
    expect(toggle).toContain('setAddingType("dis_alim")')
    const sheet = grid.slice(grid.indexOf('addingType === "dis_alim" && ('))
    expect(sheet).toContain("onCancel={purchaseFromParts ? backToParts : undefined}")
    expect(sheet).toContain("onOpenChange={(open) => { if (!open) closePurchase() }}")
    const back = grid.slice(grid.indexOf("const backToParts"), grid.indexOf("const headCls"))
    expect(back).toContain("returningToPartsRef.current = true")
    expect(back).toContain("setPurchaseFromParts(false)")
    expect(back).toContain('setAddingType("parca")')
    const close = grid.slice(grid.indexOf("const closePurchase"), grid.indexOf("const backToParts"))
    expect(close).toContain("setPurchaseFromParts(false)")
    expect(close).toContain("setAddingType(null)")
    // Geri dönüşte açıcı harcanmaz: odak yeniden açılan Parça Ekle'ye gider.
    const purchaseClose = grid.slice(grid.indexOf("const handlePurchaseCloseAutoFocus"), grid.indexOf("const closePurchase"))
    expect(purchaseClose).toMatch(/if \(returningToPartsRef\.current\) \{\s+returningToPartsRef\.current = false\s+event\.preventDefault\(\)\s+return/)
  })

  test("PurchaseFormSheet: İptal onCancel'a gider, yoksa kapatır; Kaydet her zaman kapatır", () => {
    const form = read("../technician/purchase-form-sheet.tsx")
    expect(form).toContain("onCancel?: () => void")
    const cancel = form.slice(form.indexOf("function cancel()"), form.indexOf("function cancel()") + 260)
    expect(cancel).toContain("if (!onCancel) return close()")
    expect(cancel).toContain("onCancel()")
    expect(form).toContain("onClick={cancel}")
  })

  test("+ menüsünde 'Dış alım parça' öğesi satın alma bağlamına kapılıdır", () => {
    expect(panel).toContain("const canAddPurchase = purchase != null && vehicle != null")
    const item = panel.slice(panel.indexOf("canAddPurchase && ("), panel.lastIndexOf("Dış alım parça") + 20)
    expect(item).toContain('onAddingTypeChange("dis_alim")')
  })
})

describe("ofis ekleme yüzeyi telefonda alt sayfa (#1079)", () => {
  test("detay, ekleme yüzeyini teknisyenle aynı kancadan (useIsMobile) seçip karta geçirir", () => {
    expect(detail).toContain('import { useIsMobile } from "@/hooks/use-mobile"')
    expect(detail).toContain("const isMobile = useIsMobile()")
    expect(detail).toContain('addSurface={isMobile ? "sheet" : "dialog"}')
  })

  test("kart yüzeyi ızgaraya iletir; ızgara Parça/İşçilik ve Dış Alım'ı aynı değerle açar", () => {
    expect(panel).toContain("addSurface={addSurface}")
    expect(grid).toContain("surface={addSurface}")
    expect(grid).toContain('addSurface === "sheet" ? (')
  })

  test("alt sayfa yolunda da odak dönüşü bağlıdır ve Dış Alım geçişi açıcıyı tüketmez", () => {
    expect(grid).toContain("onCloseAutoFocus={handleAddCloseAutoFocus}")
    expect(grid.match(/onCloseAutoFocus=\{handleAddCloseAutoFocus\}/g)?.length).toBe(2)
    expect(read("../shared/bottom-sheet.tsx")).toContain("onCloseAutoFocus={onCloseAutoFocus}")
    expect(read("../shared/form-surface.tsx")).toMatch(/<BottomSheet[\s\S]*onCloseAutoFocus=\{onCloseAutoFocus\}/)
  })
})
