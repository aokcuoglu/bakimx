import type { ArticleSearchResult } from "@/lib/tecdoc/catalog"
import type { BakimxProductSummary } from "@/lib/parts/bakimx-catalog"
import type { GetirbakimProduct } from "@/lib/parts/getirbakim/types"
import { normalizePartSearchTerm } from "@/lib/tr-search"
import {
  getirbakimFitLevel,
  getirbakimMatchesVehicle,
  sortGetirbakimByFit,
} from "@/lib/parts/getirbakim/fitment"

/**
 * Parça arama açılır listesinin satırları.
 *
 * Dört kaynak var ve karışmaları tehlikeli:
 *   - `catalog`: TecDoc araması `vehicle_type_id` ile scope'lu → sonuç ARACA UYGUN.
 *   - `bakimx` : BakımX'in kendi ürün kataloğu (BAK-35). Araçtan BAĞIMSIZ (Faz 1'de
 *     yalnız `universal` ürünler yayınlanıyor), o yüzden araç kataloğa bağlı
 *     olmasa da aranabilir. Fiyatı atölyenin ALIŞ fiyatıdır.
 *   - `getirbakim`: GetirBakım ticari kataloğu (fiyat/stok). Araç verilince satır
 *     uyum seviyesi taşır (tam / muhtemel / bilinmiyor, #755); uymayanlar da listelenir.
 *   - `stock`  : atölyenin kendi stok kartları, araca bağlı DEĞİL → uyarıyla gösterilir (#181)
 *     ve eklenmeden önce onay istenir (#157).
 *
 * Stok kartı seçilirse kalem `partId` ile bağlanır ve stok düşümü tetiklenir;
 * katalog ve BakımX sonuçlarında böyle bir bağ yoktur (BakımX stoğu atölyenin
 * stoğu değildir — bkz. bakimx-item.ts).
 */

export interface StockPartLite {
  id: string
  name: string
  sku: string | null
  oemNo: string | null
  brand: string | null
  stockQty: number
  unit: string
  salePrice: number | null
}

export type PartSuggestion =
  | { kind: "catalog"; article: ArticleSearchResult }
  | { kind: "bakimx"; product: BakimxProductSummary }
  /**
   * `stockPart`: aynı parça numarasını taşıyan atölye stok kartı (#1149). Varsa
   * liste tek satır gösterir ("Stokta 3 · GetirBakım'da var") ve stok kartı ayrıca
   * listelenmez.
   */
  | { kind: "getirbakim"; product: GetirbakimProduct; stockPart: StockPartLite | null }
  | { kind: "stock"; part: StockPartLite }

/**
 * Satırın bu araca uygun olduğu DOĞRULANMIŞ mı? TecDoc araması araca scope'lu;
 * GetirBakım satırı yalnız tam araç tipi doğrulandıysa (`CONFIRMED`) sayılır (#755).
 */
export function suggestionFitsVehicle(s: PartSuggestion): boolean {
  if (s.kind === "catalog") return true
  return s.kind === "getirbakim" && getirbakimFitLevel(s.product) === "guaranteed"
}

/**
 * "Yalnız bu araca uyanlar" süzgecinde kalır mı? Doğrulanmış uyuma ek olarak
 * GetirBakım'ın model düzeyindeki "muhtemelen uyumlu" satırları da kalır — rozet
 * farkı satırda görünür. BakımX (araçtan bağımsız) ve stok kartları elenir.
 */
export function suggestionMatchesVehicle(s: PartSuggestion): boolean {
  if (s.kind === "catalog") return true
  return s.kind === "getirbakim" && getirbakimMatchesVehicle(s.product)
}

/** Base UI Autocomplete'in metin karşılığı — dört kaynak için tek yer. */
export function suggestionLabel(s: PartSuggestion): string {
  if (s.kind === "catalog") return s.article.productName
  if (s.kind === "bakimx" || s.kind === "getirbakim") return s.product.name
  return s.part.name
}

/** Liste anahtarı; kaynakların kimlikleri çakışmasın diye ön ek taşır. */
export function suggestionKey(s: PartSuggestion): string {
  if (s.kind === "catalog") return `c-${s.article.tecdocArticleId}`
  if (s.kind === "bakimx") return `b-${s.product.id}`
  if (s.kind === "getirbakim") return `g-${s.product.id}`
  return `s-${s.part.id}`
}

/**
 * Sıra (#755): GetirBakım (araca tam/muhtemel uyan) → TecDoc → BakımX →
 * GetirBakım (diğerleri) → atölye stoğu.
 *
 * Araca uyan GetirBakım satırları EN ÖNDE: hem araca uyumu doğrulanmış (ya da
 * model düzeyinde olası) hem de fiyatı/stoku olan, doğrudan kaleme yazılabilen
 * tek kaynak — vitrin arama kutusundaki "uyanlar önce" deneyimi. TecDoc
 * sonuçları araca scope'lu olduğu için hemen arkasında gelir. BakımX ürünleri
 * araçtan bağımsızdır ama satılabilirliği ve fiyatı bizde kayıtlıdır. Araca
 * uymayan (ya da uyumu bilinmeyen) GetirBakım ürünleri ELENMEZ — her parça
 * aranabilir kalmalı. Stok kartları en sonda, uyarıyla listelenir.
 *
 * GetirBakım grubu içinde sıra: tam uyumlu → muhtemelen uyumlu → diğerleri,
 * her seviyede GetirBakım'ın alaka sırası korunur.
 *
 * Aynı parça iki kaynakta birden çıkabilir (atölye kataloğa da giren bir parçayı
 * stok kartı olarak da tutuyorsa). Bu durumda stok satırı elenir — katalog satırı
 * hem araca uygunluğu doğrulanmış hem de daha zengin bilgi taşır; BakımX satırı
 * ise güncel alış fiyatını taşır. Eşleştirme parça numarası üzerinden yapılır
 * (SKU ya da OEM), boşluk/harf-durumu duyarsız.
 *
 * TecDoc ↔ BakımX arasında tekilleştirme YAPILMAZ: ikisi farklı teklif (biri
 * "araca uyuyor" bilgisi, diğeri "bizden şu fiyata alınır"), aynı parça numarası
 * çıksa bile kullanıcı ikisini de görmeli.
 */
export function buildPartSuggestions(
  articles: ArticleSearchResult[],
  bakimxProducts: BakimxProductSummary[],
  stockParts: StockPartLite[],
  getirbakimProducts: GetirbakimProduct[] = [],
  /**
   * Aynı parça numaralı stok kartını GetirBakım satırına birleştir (#1149). Yalnız
   * kaynak sorusunu soran çağıran açar: birleşince stok kartı ayrı satır olmaktan
   * çıkar, GetirBakım satırını doğrudan kaleme yazan çağıranda stok kartına
   * erişim kaybolurdu.
   */
  mergeOwnStock = false,
): PartSuggestion[] {
  const cataloged = new Set(
    [
      ...articles.map((a) => a.articleNo),
      ...bakimxProducts.map((p) => p.sku),
    ]
      .map(normalizePartNo)
      .filter(Boolean)
  )
  const stock = stockParts.filter((p) => {
    const candidates = [p.sku, p.oemNo].map(normalizePartNo).filter(Boolean)
    return !candidates.some((n) => cataloged.has(n))
  })
  const getirbakim = sortGetirbakimByFit(getirbakimProducts)
  // Aynı parça numarası hem stokta hem GetirBakım'da: tek satır (#1149). Bir stok
  // kartı yalnız İLK eşleşen GetirBakım satırına bağlanır.
  const merged = new Map<string, StockPartLite>()
  const claimed = new Set<string>()
  for (const product of mergeOwnStock ? getirbakim : []) {
    const match = stock.find(
      (part) => !claimed.has(part.id) && matchesGetirbakimPartNo(part, product, getirbakim),
    )
    if (match) {
      merged.set(product.id, match)
      claimed.add(match.id)
    }
  }
  const getirbakimRow = (product: GetirbakimProduct): PartSuggestion => ({
    kind: "getirbakim",
    product,
    stockPart: merged.get(product.id) ?? null,
  })
  return [
    ...getirbakim.filter(getirbakimMatchesVehicle).map(getirbakimRow),
    ...articles.map((article): PartSuggestion => ({ kind: "catalog", article })),
    ...bakimxProducts.map((product): PartSuggestion => ({ kind: "bakimx", product })),
    ...getirbakim.filter((product) => !getirbakimMatchesVehicle(product)).map(getirbakimRow),
    ...stock.filter((part) => !claimed.has(part.id)).map((part): PartSuggestion => ({ kind: "stock", part })),
  ]
}

/**
 * Stok kartı ile GetirBakım ürünü AYNI parça mı (#1149)? Stok `sku`/`oemNo`'su
 * ürünün `partNo`'su ya da üretici parça numarasıyla birebir (ayraç/harf durumu
 * duyarsız) eşitse evet; `oemNo` eşleşmesi iki marka da dolu ve eşitse; `sku` eşleşmesinde marka eksikse listede o numarayı taşıyan tek ürün şartı.
 * `oemNumbers` / `references` ile eşleşme YAPILMAZ: OEM çapraz referansı aynı
 * parça demek değildir (uyum OEM'den çıkarılmaz).
 */
export function matchesGetirbakimPartNo(
  part: StockPartLite,
  product: GetirbakimProduct,
  allProducts: readonly GetirbakimProduct[] = [product],
): boolean {
  const productNos = [product.partNo, product.manufacturerPartNumber?.value].map(normalizePartNo).filter(Boolean)
  const hits = (nos: (string | null | undefined)[]) =>
    nos.map(normalizePartNo).filter(Boolean).some((no) => productNos.includes(no))
  const stockBrand = normalizePartSearchTerm(part.brand ?? "")
  const productBrand = normalizePartSearchTerm(product.brandName)
  const bothBranded = stockBrand !== "" && productBrand !== ""
  // `oemNo` ile eşleşme iki markanın da dolu ve eşit olmasını ister: markasız
  // bir OEM numarası başka markanın parça numarasıyla çakışabilir.
  if (hits([part.oemNo]) && bothBranded && stockBrand === productBrand) return true
  if (!hits([part.sku])) return false
  if (bothBranded) return stockBrand === productBrand
  // Marka eksikse `sku` eşleşmesi yalnız listede o numarayı taşıyan TEK ürün varsa.
  const sharing = allProducts.filter((p) =>
    [p.partNo, p.manufacturerPartNumber?.value].map(normalizePartNo).some((no) => no !== "" && [part.sku].map(normalizePartNo).includes(no)),
  )
  return sharing.length === 1
}

/** "C 27 125" ↔ "c27125" aynı parçadır; ayraç ve harf durumu elenir. */
export function normalizePartNo(value: string | null | undefined): string {
  return (value || "").toLowerCase().replace(/[^a-z0-9]/g, "")
}
