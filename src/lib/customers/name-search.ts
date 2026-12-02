import type { Prisma } from "@prisma/client"
import { normalizeCustomerNameKey } from "@/lib/customers/name-key"

/**
 * Boşluk ve Türkçe harf duyarsız müşteri adı araması (#1238, #1250).
 *
 * Prisma `contains` + `insensitive` "ABC OTO" ile "abcoto"yu, "IŞIK" ile
 * "isik"i eşleştiremez. Sorgu `normalizeCustomerNameKey` ile anahtara indirilir
 * ve `Customer.nameKey` kolonunda aranır. Kolonu veritabanı tetikleyicisi
 * (`Customer_set_name_key`, migration `20261201115343_customer_name_key`) her
 * yazımda doldurur: fullName, companyName, firstName+lastName ve contactName
 * aşağıdaki tabloyla katlanıp boşlukla birleştirilir. Boşluk anahtar
 * alfabesinin dışında olduğundan eşleşme iki alanın sınırından geçemez.
 *
 * Katlama: önce `translate` (Türkçe büyük/küçük harfler, İ/I/ı dahil, ve
 * şapkalı harfler ASCII'ye), sonra `lower`, en son harf/rakam dışı her şey
 * silinir. `translate` `lower`dan ÖNCE gelir: `lower('İ')` veritabanının
 * locale'ine bağlıdır, tablo ise değildir.
 *
 * Sınırlar: tablo dışındaki aksanlı harfler (é, ñ …) SQL'de silinir, JS'te
 * ASCII'ye iner — bu harfleri taşıyan adlar katlanmış aramada eşleşmez (ham
 * `contains` yine bulur). `db push` ile kurulmuş veritabanında tetikleyici
 * yoktur; kolon boş kalır ve yalnız ham `contains` eşleşir.
 */

/**
 * `translate` tablosu: her karakter `normalizeCustomerNameKey` ile aynı sonuca
 * iner. Migration'daki SQL fonksiyonu bu iki dizeyi birebir taşır
 * (name-search.test.ts karşılaştırır).
 */
export const NAME_FOLD_FROM = "İIıŞşĞğÜüÖöÇçÂâÎîÛû"
export const NAME_FOLD_TO = "iiissgguuooccaaiiuu"

/**
 * Mevcut arama `OR` listesine eklenecek katlanmış ad koşulu. Anahtar boşsa (3
 * karakterden kısa ya da harf/rakam içermiyor) null döner; çağıran koşulu
 * eklemez. Anahtar yalnız [a-z0-9] taşıdığı için `LIKE` joker karakteri
 * içeremez.
 */
export function customerNameKeyWhere(query: string): Prisma.CustomerWhereInput | null {
  const key = normalizeCustomerNameKey(query)
  if (!key) return null
  return { nameKey: { contains: key } }
}
