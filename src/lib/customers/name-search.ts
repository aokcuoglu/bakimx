import { Prisma } from "@prisma/client"
import type { RawQueryDb } from "@/lib/customers/duplicate-tax-number"
import { normalizeCustomerNameKey } from "@/lib/customers/name-key"

/**
 * Boşluk ve Türkçe harf duyarsız müşteri adı araması (#1238).
 *
 * Prisma `contains` + `insensitive` "ABC OTO" ile "abcoto"yu, "IŞIK" ile
 * "isik"i eşleştiremez. Sorgu `normalizeCustomerNameKey` ile anahtara indirilir;
 * kolonlar SQL'de aynı anahtara katlanır ve eşleşen id'ler döner. Çağıran bu
 * id'leri mevcut `OR` listesine `{ id: { in } }` olarak ekler.
 *
 * Katlama: önce `translate` (Türkçe büyük/küçük harfler, İ/I/ı dahil, ve
 * şapkalı harfler ASCII'ye), sonra `lower`, en son harf/rakam dışı her şey
 * silinir. `translate` `lower`dan ÖNCE gelir: `lower('İ')` veritabanının
 * locale'ine bağlıdır, tablo ise değildir.
 *
 * Sınırlar: tablo dışındaki aksanlı harfler (é, ñ …) SQL'de silinir, JS'te
 * ASCII'ye iner — bu harfleri taşıyan adlar katlanmış aramada eşleşmez (ham
 * `contains` yine bulur). Sorgu atölyenin tüm müşterilerini tarar; on binlerce
 * kayıtlı atölyeler için ayrık bir `nameKey` kolonu ya da fonksiyonel indeks
 * ayrı bir iş olarak ele alınmalı.
 */

/** `translate` tablosu: her karakter `normalizeCustomerNameKey` ile aynı sonuca iner. */
export const NAME_FOLD_FROM = "İIıŞşĞğÜüÖöÇçÂâÎîÛû"
export const NAME_FOLD_TO = "iiissgguuooccaaiiuu"

const fold = (column: Prisma.Sql) =>
  Prisma.sql`regexp_replace(lower(translate(coalesce(${column}, ''), ${NAME_FOLD_FROM}, ${NAME_FOLD_TO})), '[^a-z0-9]', '', 'g')`

/**
 * Adı (bireysel tam ad, ad+soyad, firma adı, yetkili) katlanmış sorgu
 * anahtarını içeren müşterilerin id'leri; en yeni önce. Anahtar boşsa (3
 * karakterden kısa ya da harf/rakam içermiyor) veritabanına gidilmez.
 */
export async function findCustomerIdsByNameKey(
  db: RawQueryDb,
  workshopId: string,
  query: string,
  limit: number,
): Promise<string[]> {
  const key = normalizeCustomerNameKey(query)
  if (!key) return []
  const pattern = `%${key}%`
  const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT id FROM "Customer"
    WHERE "workshopId" = ${workshopId}
      AND (
        ${fold(Prisma.sql`"fullName"`)} LIKE ${pattern}
        OR ${fold(Prisma.sql`"companyName"`)} LIKE ${pattern}
        OR ${fold(Prisma.sql`coalesce("firstName", '') || coalesce("lastName", '')`)} LIKE ${pattern}
        OR ${fold(Prisma.sql`"contactName"`)} LIKE ${pattern}
      )
    ORDER BY "createdAt" DESC
    LIMIT ${limit}
  `)
  return rows.map((row) => row.id)
}
