import { z } from "zod/v4"
import { ORDER_ITEM_UNITS } from "@/lib/orders/quantity"
import { parseTRYToKurus } from "@/lib/money"
import { REPLACEMENT_SOURCES } from "@/lib/orders/item-replace"

/** Kuruş sütunları int4: üst sınır 20.000.000 ₺ (taşmadan önce anlamlı hata). */
export const MAX_KURUS = 2_000_000_000
const MAX_KURUS_MESSAGE = "Tutar en fazla 20.000.000 ₺ olabilir"

export const serviceOrderItemSchema = z.object({
  type: z.enum(["part", "labor", "external_labor"], {
    error: "Geçerli bir kalem tipi seçiniz (parça/işçilik/dış işçilik)",
  }),
  name: z.string().min(1, "Kalem adı zorunludur"),
  quantity: z.coerce.number().positive("Miktar 0'dan büyük olmalıdır").max(999, "Miktar en fazla 999 olabilir")
    .multipleOf(0.001, "Miktar en çok 3 ondalık basamaklı olabilir").default(1),
  // Money is integer kuruş (client converts TRY -> kuruş before submit).
  unitPrice: z.coerce.number().int("Birim fiyat kuruş (tam sayı) olmalıdır").min(0, "Birim fiyat negatif olamaz").optional(),
  totalPrice: z.coerce.number().int("Toplam fiyat kuruş (tam sayı) olmalıdır").min(0, "Toplam fiyat negatif olamaz").optional(),
  note: z.string().optional(),
  // Kendi stoğundan seçilen parça (DB PartStockItem.id) — boşsa manuel/katalog parçası.
  partId: z.string().optional(),
  // TecDoc katalog bağı — parça araç kataloğundan seçildiyse dolu
  tecdocArticleId: z.coerce.number().int("TecDoc parça no tam sayı olmalıdır").positive().optional(),
  // Parça markası (TecDoc supplier adı veya serbest metin).
  brand: z.string().optional(),
  // Seçilen kategori etiketi (yaprak düğüm adı veya serbest metin).
  category: z.string().optional(),
  // TecDoc kategori düğüm id'si; serbest metin kategoride gönderilmez.
  categoryId: z.coerce.number().int("Kategori id tam sayı olmalıdır").positive().optional(),
  // BakımX katalog ürünü (BAK-35). Doluysa kalemin kimlik/fiyat alanları SUNUCUDA
  // ürün kaydından türetilir — istemciden gelen ad/fiyat yazılmaz.
  bakimxProductId: z.string().optional(),
  // GetirBakım ürünü. Doluysa kimlik/fiyat SUNUCUDA sağlayıcıdan türetilir.
  getirbakimProductId: z.string().optional(),
  /**
   * Satır KDV'ye tabi mi (BAK-53). `true`/alan yok → tabi; `false` → belgenin
   * KDV'si bu satıra uygulanmaz (src/lib/totals.ts tek karar noktası).
   * `z.coerce.boolean()` KULLANMA: "false" dizesi `true`'ya çevrilir.
   */
  includeVat: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
})

/**
 * İş emri kalemi kısmi güncelleme şeması — yalnızca gönderilen alanlar güncellenir.
 * quantity/unitPrice create ile aynı kurallara tabidir; hepsi optional.
 */
export const serviceOrderItemUpdateSchema = z.object({
  name: z.string().min(1, "Kalem adı boş olamaz").optional(),
  sku: z.string().optional(),
  unit: z.enum(ORDER_ITEM_UNITS, { error: "Geçerli bir birim seçiniz" }).optional(),
  quantity: z.coerce.number().positive("Miktar 0'dan büyük olmalıdır").max(999, "Miktar en fazla 999 olabilir")
    .multipleOf(0.001, "Miktar en çok 3 ondalık basamaklı olabilir").optional(),
  unitPrice: z.coerce.number().int("Birim fiyat kuruş (tam sayı) olmalıdır").min(0, "Birim fiyat negatif olamaz").optional(),
  note: z.string().optional(),
  // Yalnız dış işçilikte kullanılan "nerede yaptırıldı" bilgisi. Parça
  // tedarikçisi satın alma akışının kendi kapısından güncellenir.
  supplierName: z.string().trim().max(160, "Tedarikçi adı en fazla 160 karakter olabilir").optional(),
  // Yalnız dış işçilikte: dışarıya ödenen tutar (kuruş, KDV hariç, #749).
  purchasePriceKurus: z.coerce
    .number()
    .int("Alış fiyatı kuruş (tam sayı) olmalıdır")
    .min(0, "Alış fiyatı negatif olamaz")
    .optional(),
  brand: z.string().optional(),
  category: z.string().optional(),
  categoryId: z.coerce.number().int("Kategori id tam sayı olmalıdır").positive().nullable().optional(),
  // Katalogdan parça seçilince kurulur / serbest metne dönülünce (boş string) temizlenir.
  tecdocArticleId: z.coerce.number().int("TecDoc parça no tam sayı olmalıdır").positive().nullable().optional(),
  /**
   * Parçayı arama önerisiyle YERİNDE değiştirme (#1339). `source` gönderildiyse
   * kalemin kimliği komple yenilenir; kimlik alanları (`partId`,
   * `bakimxProductId`, `getirbakimProductId`, `tecdocArticleId`) o zaman
   * birlikte okunur, boş = bağ yok. `source` olmadan kimlik alanı gönderilemez.
   * `purchase` bilerek yok: dış alım kalemi değiştirilemez.
   */
  source: z.enum(REPLACEMENT_SOURCES, { error: "Geçersiz parça kaynağı" }).optional(),
  partId: z.string().min(1).nullable().optional(),
  bakimxProductId: z.string().min(1).nullable().optional(),
  getirbakimProductId: z.string().min(1).nullable().optional(),
  /**
   * Satır KDV'ye tabi mi (BAK-53). `true`/alan yok → tabi; `false` → belgenin
   * KDV'si bu satıra uygulanmaz (src/lib/totals.ts tek karar noktası).
   * `z.coerce.boolean()` KULLANMA: "false" dizesi `true`'ya çevrilir.
   */
  includeVat: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
})

/**
 * Teknisyenin dışarıdan aldığı parça (source=purchase) kalemi oluşturma şeması.
 * Para değerleri kuruş; client TRY→kuruş çevirir. purchasedAt (dd.MM.yyyy) ve
 * fotoğraf action tarafında ayrıca ele alınır.
 */
export const purchaseItemCreateSchema = z.object({
  name: z.string().min(1, "Parça adı zorunludur"),
  sku: z.string().optional(),
  quantity: z.coerce.number().int("Miktar tam sayı olmalıdır").min(1, "Miktar en az 1 olmalıdır").default(1),
  purchasePriceKurus: z.coerce
    .number()
    .int("Alış fiyatı kuruş (tam sayı) olmalıdır")
    .min(0, "Alış fiyatı negatif olamaz")
    .max(MAX_KURUS, MAX_KURUS_MESSAGE),
  /**
   * Satış birim fiyatı (kuruş, #1148). Verilmezse satış fiyatı alıştan dolar
   * (teknisyen akışı); Parça ekle formunda usta ikisini ayrı girer.
   */
  unitPrice: z.coerce
    .number()
    .int("Birim fiyat kuruş (tam sayı) olmalıdır")
    .min(0, "Birim fiyat negatif olamaz")
    .max(MAX_KURUS, MAX_KURUS_MESSAGE)
    .optional(),
  supplierName: z.string().optional(),
  supplierId: z.string().optional(),
  purchasedById: z.string().optional(),
  // --- Katalog eşleşmesi (BAK-84) ---
  // Dışarıdan alınan parçanın numarası araç kataloğunda çıktıysa usta eşleştirir
  // ve kalem katalog bağıyla kaydedilir. `partId`/`bakimxProductId` BİLEREK yok:
  // biri stok düşerdi, diğeri satırı `source=bakimx` sayardı (bkz. purchase-match.ts).
  tecdocArticleId: z.coerce.number().int("TecDoc parça no tam sayı olmalıdır").positive().optional(),
  brand: z.string().optional(),
  category: z.string().optional(),
  categoryId: z.coerce.number().int("Kategori id tam sayı olmalıdır").positive().optional(),
})

/**
 * Dış alım kalemi düzenleme şeması. İki yüzey kullanır: masa tarafı detay modal'ı
 * (tedarikçi/tarih/alış fiyatı) ve teknisyen kartının düzenlemesi (BAK-84 — parça
 * adı, numarası, miktarı, markası ve katalog bağı). Satış unitPrice'ı grid'deki
 * mevcut alandan bağımsız düzenlenir; burada YER ALMAZ.
 */
export const purchaseItemUpdateSchema = z.object({
  purchasePriceKurus: z.coerce
    .number()
    .int("Alış fiyatı kuruş (tam sayı) olmalıdır")
    .min(0, "Alış fiyatı negatif olamaz")
    .max(MAX_KURUS, MAX_KURUS_MESSAGE)
    .optional(),
  supplierName: z.string().nullable().optional(),
  supplierId: z.string().nullable().optional(),
  name: z.string().min(1, "Parça adı boş olamaz").optional(),
  sku: z.string().nullable().optional(),
  quantity: z.coerce.number().int("Miktar tam sayı olmalıdır").min(1, "Miktar en az 1 olmalıdır").optional(),
  brand: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  categoryId: z.coerce.number().int("Kategori id tam sayı olmalıdır").positive().nullable().optional(),
  // Katalogla eşleştirilince kurulur, eşleşme kaldırılınca (boş string) temizlenir.
  tecdocArticleId: z.coerce.number().int("TecDoc parça no tam sayı olmalıdır").positive().nullable().optional(),
})

/**
 * Fatura bilgisi elle girilir (fatura entegrasyonu yok). İki alan da boş
 * bırakılabilir — boş değer alanı temizler. Tarih, DatePicker'ın depolama
 * biçiminde (GG.AA.YYYY) gelir; sunucu tarafında `trDateToDate` ile Date'e çevrilir.
 */
export const orderInvoiceSchema = z.object({
  invoiceNo: z.string().trim().max(50, "Fatura numarası en fazla 50 karakter olabilir"),
  invoiceDate: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{2}\.\d{2}\.\d{4}$/.test(v), "Geçerli bir tarih seçiniz"),
})

/**
 * Parça ekle formunun (Stoktan / Dışarıdan alındı, #1148) istemci şeması.
 *
 * Alanlar formdaki ham metindir (miktar/para `"1.299,50"` gibi gelir); kuruşa ve
 * sayıya çevirme gönderimde yapılır. Sunucu yine kendi şemasıyla doğrular
 * (`serviceOrderItemSchema` / `purchaseItemCreateSchema`) — bu şema yalnız
 * kullanıcıya alan başına doğru mesajı verir. Kaynağa göre kural: Dışarıdan
 * alındıda maliyet fiyatı zorunlu ve miktar tam sayı; tedarikçi boş kalabilir
 * (tezgâhta adı bilinmeyen alım kaydedilebilsin).
 */
export const partAddFormSchema = z
  .object({
    source: z.enum(["stock", "purchase"]),
    brand: z.string().trim().max(80, "Marka en fazla 80 karakter olabilir"),
    sku: z.string().trim().max(60, "Stok kodu en fazla 60 karakter olabilir"),
    name: z.string().trim().min(1, "Açıklama zorunludur").max(200, "Açıklama en fazla 200 karakter olabilir"),
    quantity: z.string().trim().min(1, "Miktar zorunludur"),
    unit: z.enum(ORDER_ITEM_UNITS),
    unitPrice: z.string().trim(),
    supplierName: z.string().trim().max(120, "Tedarikçi adı en fazla 120 karakter olabilir"),
    supplierId: z.string(),
    purchasePrice: z.string().trim(),
    purchasedAt: z.string(),
    purchasedById: z.string(),
  })
  .superRefine((value, ctx) => {
    const quantity = Number(value.quantity.replace(",", "."))
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 999) {
      ctx.addIssue({ code: "custom", path: ["quantity"], message: "Miktar 0'dan büyük, en fazla 999 olmalıdır" })
    } else if (value.source === "purchase" && !Number.isInteger(quantity)) {
      ctx.addIssue({ code: "custom", path: ["quantity"], message: "Miktar tam sayı olmalıdır" })
    }
    if (value.unitPrice && !isMoneyText(value.unitPrice)) {
      ctx.addIssue({ code: "custom", path: ["unitPrice"], message: "Geçerli bir birim fiyat giriniz (en fazla 20.000.000 ₺)" })
    }
    if (value.source === "purchase") {
      if (!value.purchasePrice) {
        ctx.addIssue({ code: "custom", path: ["purchasePrice"], message: "Maliyet fiyatı zorunludur" })
      } else if (!isMoneyText(value.purchasePrice)) {
        ctx.addIssue({ code: "custom", path: ["purchasePrice"], message: "Geçerli bir maliyet fiyatı giriniz (en fazla 20.000.000 ₺)" })
      }
    }
  })

export type PartAddFormValues = z.infer<typeof partAddFormSchema>

/** `parseTRYToKurus` ile aynı kabul kümesi: negatif olmayan, kuruşa çevrilebilen tutar. */
function isMoneyText(text: string): boolean {
  const kurus = parseTRYToKurus(text)
  return kurus != null && kurus >= 0 && kurus <= MAX_KURUS
}
