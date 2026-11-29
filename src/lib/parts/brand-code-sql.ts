import { Prisma } from "@prisma/client"
import { FOLD_FROM, FOLD_TO } from "@/lib/tr-search"
import { CODE_LOOKUP_MIN_LEN, brandKey } from "@/lib/parts/brand-code-lookup"
import { normalizePartNo } from "@/lib/parts/suggestions"

/**
 * Marka → Stok kodu aramasının DB daraltması (#1148). Prisma `equals insensitive`
 * yalnız harf durumunu yok sayar; birleştirme/eşleştirme ise aksan ve ayraçları da
 * katlar ("Mann-Filter" == "MANN FILTER"). Süzgeç eşleştirmeden dar olursa kart
 * sessizce kaçar (satır stoksuz, partId'siz eklenir). Bu yüzden kolon, JS'teki
 * `normalizePartSearchTerm` ile AYNI anahtara indirilip eşitlikle karşılaştırılır
 * ve kod DB'de daraltılır — "ilk N marka satırını çek, JS'te ele" kesintisi yok.
 */
export const foldColumn = (col: string) =>
  Prisma.sql`regexp_replace(translate(lower(${Prisma.raw(col)}), ${FOLD_FROM}, ${FOLD_TO}), '[^a-z0-9]', '', 'g')`

/** Sorgunun bağlayacağı katlanmış (marka, kod) çifti; aranamayacak girdide null. */
function keys(brand: string, code: string): { brandK: string; codeK: string } | null {
  const brandK = brandKey(brand)
  const codeK = normalizePartNo(code)
  if (!brandK || codeK.length < CODE_LOOKUP_MIN_LEN) return null
  return { brandK, codeK }
}

/** Atölyenin aktif stok kartları — marka katlanmış eşit, SKU ya da OEM katlanmış eşit. */
export function stockBrandCodeQuery(workshopId: string, brand: string, code: string): Prisma.Sql | null {
  const k = keys(brand, code)
  if (!k) return null
  return Prisma.sql`
    SELECT id, name, sku, "oemNo", brand, "stockQty", unit, "salePrice"
    FROM "PartStockItem"
    WHERE "workshopId" = ${workshopId}
      AND "isActive" = true
      AND ${foldColumn('"brand"')} = ${k.brandK}
      AND (${foldColumn('"sku"')} = ${k.codeK} OR ${foldColumn('"oemNo"')} = ${k.codeK})
    ORDER BY name ASC
    LIMIT 20
  `
}

/** Marka katlanmış eşit; SKU ya da OEM numarası katlanmış eşit BakımX ürün id'leri. */
export function bakimxBrandCodeIdsQuery(brand: string, code: string): Prisma.Sql | null {
  const k = keys(brand, code)
  if (!k) return null
  return Prisma.sql`
    SELECT id
    FROM bakimx_products
    WHERE ${foldColumn("brand_name")} = ${k.brandK}
      AND (
        ${foldColumn("sku")} = ${k.codeK}
        OR EXISTS (SELECT 1 FROM unnest(oem_numbers) AS n WHERE ${foldColumn("n")} = ${k.codeK})
      )
    LIMIT 50
  `
}
