import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * #1070 / #1148 — "Parça ekle" tek formdur; "Dışarıdan alındı" kaynağı yalnız
 * sunucunun hesapladığı `canPurchase` (procurement eklentisi + `parts.purchase`
 * yetkisi) doğruysa sunulur. Kaydı ofis ve teknisyen aynı `PartAddForm` →
 * `/api/orders/purchases` → `addPurchaseItemAction` hattıyla yapar.
 */

const read = (rel: string) => readFileSync(join(import.meta.dir, rel), "utf8")
const grid = read("parts-labor-grid.tsx")
const panel = read("order-management-panel.tsx")
const form = read("../parts/part-add-form.tsx")
const detail = read("work-order-detail.tsx")
const page = readFileSync(join(process.cwd(), "src/app/(app)/orders/[id]/page.tsx"), "utf8")

describe("Parça ekle tek form (#1148)", () => {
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

  test("ızgara tek PartAddForm çizer; ayrı dış alım yüzeyi ve kip geçişi yok", () => {
    expect(grid).toContain("<PartAddForm")
    expect(grid).toContain("purchase={purchase ?? null}")
    expect(grid).not.toContain("dis_alim")
    expect(grid).not.toContain("PurchaseFormSheet")
    expect(panel).not.toContain("dis_alim")
    expect(panel).not.toContain("Dış alım parça")
  })

  test("kaynak seçimi yalnız iki kaynak varken çizilir; dış alım bağlam + iş emri ister", () => {
    expect(form).toContain("const canPurchase = purchase != null && orderId != null")
    expect(form).toContain("sources.length > 1")
  })

  test("İptal formu kapatır (onClose); dış alım /api/orders/purchases'a gider", () => {
    expect(form).toContain("onClick={onClose}")
    expect(form).toContain('"/api/orders/purchases"')
  })
})

describe("ofis ekleme yüzeyi telefonda alt sayfa (#1079)", () => {
  test("detay, ekleme yüzeyini teknisyenle aynı kancadan (useIsMobile) seçip karta geçirir", () => {
    expect(detail).toContain('import { useIsMobile } from "@/hooks/use-mobile"')
    expect(detail).toContain("const isMobile = useIsMobile()")
    expect(detail).toContain('addSurface={isMobile ? "sheet" : "dialog"}')
  })

  test("kart yüzeyi ızgaraya iletir; ızgara Parça/İşçilik ve Parça ekle formunu aynı değerle açar", () => {
    expect(panel).toContain("addSurface={addSurface}")
    expect(grid).toContain("surface={addSurface}")
    expect(grid).toContain('addSurface === "sheet" ? (')
  })

  test("odak dönüşü bağlıdır: Parça ekle formu da açana döner", () => {
    expect(grid).toContain("onCloseAutoFocus={onAddDialogCloseAutoFocus}")
    expect(read("../shared/bottom-sheet.tsx")).toContain("onCloseAutoFocus={onCloseAutoFocus}")
    expect(read("../shared/form-surface.tsx")).toMatch(/<BottomSheet[\s\S]*onCloseAutoFocus=\{onCloseAutoFocus\}/)
  })
})
