import type { GetirbakimProduct } from "@/lib/parts/getirbakim/types"
import { isGetirbakimSelectable } from "@/lib/parts/getirbakim-item"
import { fillFromGetirbakim, fillFromGetirbakimText, type PartFill } from "@/lib/parts/part-add-draft"
import type { StockPartLite } from "@/lib/parts/suggestions"

/**
 * "Parça nereden gelecek?" penceresinin SAF modeli (#1149). Bir GetirBakım ürünü
 * seçilince atölye üç yoldan birini seçer; hangisinin açık olduğu burada karar
 * verilir ve testlidir, bileşen yalnız çizer.
 *
 *  - `own_stock`     : atölyenin kendi stoğundan (stok kartı varsa stok düşer).
 *  - `order`         : GetirBakım'dan sipariş (GetirBakım kalemi; stok DÜŞMEZ,
 *                      sipariş "Tedarikçi fiyatları" penceresinde onaylanır).
 *  - `other_supplier`: başka tedarikçiden alındı (dış alım kaydı).
 *
 * GetirBakım sınırı: yalnız atölyeye açık alanlar (ad, parça no, stok kartı adedi,
 * tedarik edilebilirlik) kullanılır; tedarikçi maliyeti/marjı bu modele girmez.
 */
export type GetirbakimSourceChoice = "own_stock" | "order" | "other_supplier"

export interface GetirbakimSourceOption {
  choice: GetirbakimSourceChoice
  title: string
  note: string | null
  enabled: boolean
}

export function getirbakimSourceOptions({
  product,
  stockPart,
  stockLookupPending,
  stockLookupFailed = false,
  canStock,
  canPurchase,
  hasOrder,
  replacing = false,
}: {
  product: GetirbakimProduct
  /** Aynı parça numaralı atölye stok kartı; yoksa null. */
  stockPart: StockPartLite | null
  /** Stok kartı hâlâ aranıyor (liste satırı kartı taşımıyorsa). */
  stockLookupPending: boolean
  /** Stok kartı araması ağ/sunucu hatasıyla bitti — "kart yok" DEĞİL, bilinmiyor. */
  stockLookupFailed?: boolean
  /** Kalem ekleme yetkisi (`onAddStockLine`): stok ve sipariş seçenekleri buna bağlı. */
  canStock: boolean
  /** Dış alım yetkisi + iş emri bağlamı (sipariş adımını da bu yetki taşır). */
  canPurchase: boolean
  /** İş emri var mı — teklif düzenleyicide sipariş sonrası adımı yok. */
  hasOrder: boolean
  /**
   * "Kalemi düzenle"de mevcut kalemin parçası değiştiriliyor (#1359). "Başka
   * tedarikçiden aldım" sunulmaz: o yol yeni bir dış alım kaydı (tedarikçi, alış
   * fiyatı, tarih, alan kişi) açar; mevcut kalem dış alıma çevrilemez (#1339 —
   * `REPLACEMENT_SOURCES`te `purchase` yok). Dış alım Parça ekle'den eklenir.
   */
  replacing?: boolean
}): GetirbakimSourceOption[] {
  const options: GetirbakimSourceOption[] = []

  if (canStock) {
    if (stockPart) {
      const empty = stockPart.stockQty <= 0
      options.push({
        choice: "own_stock",
        title: "Kendi stoğumdan",
        note: empty ? "Stok kartında adet yok" : `Stokta ${stockPart.stockQty} ${stockPart.unit}`,
        enabled: !empty,
      })
    } else if (stockLookupFailed) {
      options.push({ choice: "own_stock", title: "Kendi stoğumdan", note: "Stok kartı kontrol edilemedi", enabled: false })
    } else if (stockLookupPending) {
      options.push({ choice: "own_stock", title: "Kendi stoğumdan", note: "Stok kartı aranıyor…", enabled: false })
    } else {
      options.push({
        choice: "own_stock",
        title: "Kendi stoğumdan",
        // Değiştirmede kalem eklenmez, mevcut kaleme uygulanır (#1359).
        note: replacing ? "Stok kartı yok — stok düşülmeden uygulanır" : "Stok kartı yok — stok düşülmeden eklenir",
        enabled: true,
      })
    }

    const orderable = isGetirbakimSelectable(product)
    options.push({
      choice: "order",
      title:
        hasOrder && canPurchase
          ? "GetirBakım'dan sipariş et"
          : replacing
            ? "GetirBakım ürünü olarak kullan"
            : "GetirBakım ürünü olarak ekle",
      note: orderable ? null : "GetirBakım'da şu anda tedarik edilemiyor",
      enabled: orderable,
    })
  }

  if (canPurchase && !replacing) {
    options.push({ choice: "other_supplier", title: "Başka tedarikçiden aldım", note: null, enabled: true })
  }

  return options
}

/**
 * "GetirBakım'dan sipariş et" seçilip kalem eklendikten sonra o kalemin "Tedarikçi
 * fiyatları" penceresi kendiliğinden açılır mı? Yalnız iş emrinde (teklifte
 * sipariş adımı yok) ve kullanıcı dış alım yetkisi + `procurement` planına sahipse
 * (`purchase` bağlamı yalnız o zaman verilir). Pencerede sipariş yine kullanıcı
 * onayıyla verilir; otomatik teklif/satın alma yoktur.
 */
export function shouldOpenSupplierPricesAfterAdd({
  choice,
  hasOrder,
  canProcure,
}: {
  choice: GetirbakimSourceChoice
  hasOrder: boolean
  canProcure: boolean
}): boolean {
  return choice === "order" && hasOrder && canProcure
}

/**
 * "Kalemi düzenle"de kaynak seçiminin kaleme etkisi (#1359) — Parça ekle formundaki
 * `chooseGetirbakimSource` ile aynı eşleme, yalnız kalem yerinde değişir:
 *  - `own_stock` + stok kartı: modalın stok yolu (#157 araca uyum onayı, sonra
 *    stok kartı kimliği; Kaydet eski kartı iade edip yenisini ayırır).
 *  - `own_stock`, kart yok: GetirBakım'ın YALNIZ metni, kimlik serbest (stok düşmez).
 *  - `order`: GetirBakım kalemi; Kaydet'ten sonra "Tedarikçi fiyatları" penceresi
 *    eklemedeki kuralla (`shouldOpenSupplierPricesAfterAdd`) açılır.
 *  - `other_supplier`: değiştirmede sunulmaz (bkz. `replacing`) → null.
 */
export type GetirbakimReplacementStep =
  | { kind: "confirm_stock"; part: StockPartLite }
  | { kind: "fill"; fill: PartFill; choice: GetirbakimSourceChoice }

export function getirbakimReplacementStep(
  choice: GetirbakimSourceChoice,
  product: GetirbakimProduct,
  stockPart: StockPartLite | null,
): GetirbakimReplacementStep | null {
  if (choice === "other_supplier") return null
  if (choice === "own_stock") {
    return stockPart
      ? { kind: "confirm_stock", part: stockPart }
      : { kind: "fill", fill: fillFromGetirbakimText(product), choice }
  }
  return { kind: "fill", fill: fillFromGetirbakim(product), choice }
}
