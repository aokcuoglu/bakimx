import type { Prisma } from "@prisma/client"

/**
 * Atölyenin Organization'ını işlem içinde, tek seferlik garanti eder (#1095).
 *
 * İlk şube oluşturulurken kaynak atölyenin `organizationId`'si boştur. Eskiden değer
 * işlem DIŞINDA okunup içeride koşulsuz `organization.create` + `workshop.update`
 * yapılıyordu: eşzamanlı iki istek iki ayrı kuruluş açıyor, ikinci update birincinin
 * bağını eziyor ve şubeler iki kuruluşa bölünüyordu (hak sayımı yanlış kuruluşta).
 *
 * Akış:
 * 1. Kilitsiz hızlı okuma — değer doluysa döner. `organizationId` bir kez yazıldıktan
 *    sonra asla null'a dönmez, bu yüzden kilitsiz okuma güvenlidir.
 * 2. Boşsa satır `FOR UPDATE` ile kilitlenip AYNI ifadede yeniden okunur. READ COMMITTED
 *    altında bekleyen işlem, kilidi bırakanın commit ettiği değeri görür ve onu döner
 *    (iki istek aynı kuruluşta birleşir). Serializable/RepeatableRead altında bekleyen
 *    taraf birleşmek yerine serileştirme hatası alırdı — bu yardımcı READ COMMITTED'a
 *    (Postgres varsayılanı) dayanır.
 * 3. Hâlâ boşsa kuruluş oluşturulur ve atölyeye bağlanır.
 *
 * Kilit sırası: kaynak satır YALNIZ kuruluşu boşken kilitlenir. O durumda kaynak
 * atölye hesabın kendisidir (`resolveBillingAccount` kuruluşsuz atölyeyi kendi hesabı
 * sayar; kuruluş oluşturulduktan sonra da tek müşteri atölyesi = en eski müşteri
 * atölyesi odur). Çağıranın ardından aldığı hesap `FOR UPDATE` kilidi aynı satırı
 * yeniden kilitler; `approveWorkshop` ve `scripts/workshop-admin.ts`in hesap → şube
 * sırasına yeni bir kilit sırası eklenmez. Bu iddia `kind = "customer"` kaynak için
 * geçerlidir: `resolveBillingAccount` yalnız müşteri atölyelerini sayar, kuruluşsuz bir
 * `internal` kaynakta hesap ilk isteğin şubesi çıkabilir ve kilit sırası ters döner
 * (Postgres bir tarafı deadlock hatasıyla düşürür; veri bozulmaz).
 *
 * `tx` gerçek bir işlem istemcisi olmak ZORUNDA (global prisma'da FOR UPDATE anlamsız).
 */
export async function ensureWorkshopOrganizationTx(
  tx: Prisma.TransactionClient,
  workshopId: string,
  workshopName: string,
): Promise<string> {
  const current = await tx.workshop.findUnique({
    where: { id: workshopId },
    select: { organizationId: true },
  })
  if (!current) throw new Error("WORKSHOP_MISSING")
  if (current.organizationId) return current.organizationId

  const rows = await tx.$queryRaw<Array<{ organizationId: string | null }>>`SELECT "organizationId" FROM "Workshop" WHERE id = ${workshopId} FOR UPDATE`
  if (rows.length === 0) throw new Error("WORKSHOP_MISSING")
  const locked = rows[0].organizationId
  if (locked) return locked

  const org = await tx.organization.create({
    data: { name: workshopName },
    select: { id: true },
  })
  await tx.workshop.update({
    where: { id: workshopId },
    data: { organizationId: org.id },
  })
  return org.id
}
