import type { Prisma } from "@prisma/client"
import { pickAccountWorkshopId } from "./account-pick"

/**
 * Şubelerin hesap atölyesinden devraldığı paket/dönem alanları (#1050).
 * `approvalStatus`, `extraSeats`, `liteFreeGrantedAt` ve `addons` BİLİNÇLİ
 * olarak dışarıda: koltuk atölye başınadır, ek özellikler kendi fan-out'unu
 * (`applyAddonEntitlementsTx`) kullanır.
 *
 * #1128 kararları (2026-11-29):
 * - `liteFreeGrantedAt` bu fan-out'ta ve #1108 onarımında devralınmaz (alan
 *   listede yok). Lite satıştan kalktı (#782, #830); alan, #626 kampanyasından
 *   kalan ömür boyu ücretsiz damgasıdır ve yalnız `planTier === "lite"` iken
 *   geçerlidir (`hasLifetimeLite`). Pratikte şube yine hesabın erişimini izler:
 *   bu hesaplar `active` + dönemsiz yazılır (`approveWorkshop`), şube de altı
 *   alanı devralınca damgasız aynı erişimi alır. Damga yalnız hesabın kendi
 *   durumu kilitliyken (`expired`/`canceled`) fark yaratır; o şube
 *   `still_locked` kalır ve elle ele alınır. Şube AÇILIRKEN damga kopyalanır
 *   (`api/branches/route.ts`); bu bilinen ve zararsız bir farktır.
 * - Kilitlemeyen kayma için ayrı ya da toplu eşitleme yapılmaz. Kendi dönemi
 *   hesaptan uzun olan şube (#1050 öncesi aldığı yıllık paket) ya da kilitlemeyen
 *   eski `trialEndsAt` kendi değerini korur; ne #1108 onarımı ne `sync-branches`
 *   onu kendiliğinden kısaltır. Şubenin kendi dönemi bitip kilitlendiğinde #1108'in
 *   tembel onarımı onu hesaba hizalar.
 * - İSTİSNA (bilinçli, kabul edildi): hesabın paketi yazıldığında
 *   (`syncBranchPlanIfAccountTx` — aktivasyon, admin onayı/plan, CLI) tüm şubeler
 *   hesabın alanlarını devralır; uzun dönemli eski şube de bu anda hesaba
 *   hizalanır. Tek paket modeli budur; durum yalnız eski veride ve nadirdir,
 *   gerekirse tek tek elle telafi edilir.
 */
export const BRANCH_INHERITED_PLAN_FIELDS = [
  "planTier",
  "subscriptionStatus",
  "billingCycle",
  "currentPeriodEnd",
  "trialStartedAt",
  "trialEndsAt",
] as const

/**
 * Hesap atölyesinin paket alanlarını kuruluşun diğer müşteri atölyelerine yazar.
 * Çağıran, hesap atölyesi satırını transaction içinde kilitlemiş olmalıdır.
 * Kuruluşsuz atölyede no-op.
 */
export async function syncBranchPlanFromAccountTx(
  tx: Prisma.TransactionClient,
  accountWorkshopId: string,
): Promise<number> {
  const account = await tx.workshop.findUnique({
    where: { id: accountWorkshopId },
    select: {
      organizationId: true,
      planTier: true,
      subscriptionStatus: true,
      billingCycle: true,
      currentPeriodEnd: true,
      trialStartedAt: true,
      trialEndsAt: true,
    },
  })
  if (!account || !account.organizationId) return 0
  const { organizationId, ...fields } = account
  const result = await tx.workshop.updateMany({
    where: { organizationId, kind: "customer", id: { not: accountWorkshopId } },
    data: fields,
  })
  return result.count
}

/** Atölyenin kuruluşundaki hesap atölyesi id'si; kuruluşsuz/bulunamayan için null. */
export async function findAccountIdTx(tx: Prisma.TransactionClient, workshopId: string): Promise<string | null> {
  const self = await tx.workshop.findUnique({ where: { id: workshopId }, select: { organizationId: true } })
  if (!self?.organizationId) return null
  const rows = await tx.workshop.findMany({
    where: { organizationId: self.organizationId, kind: "customer" },
    select: { id: true, createdAt: true },
  })
  return rows.length > 0 ? pickAccountWorkshopId(rows) : null
}

/**
 * `workshopId` kendi kuruluşunun hesap atölyesiyse paket alanlarını şubelere yayar;
 * şube (ya da kuruluşsuz atölye) ise hiçbir şey yapmaz. Plan yazan her yol
 * (aktivasyon, admin, CLI) transaction içinde yazımdan SONRA bunu çağırır.
 */
export async function syncBranchPlanIfAccountTx(tx: Prisma.TransactionClient, workshopId: string): Promise<number> {
  const accountId = await findAccountIdTx(tx, workshopId)
  return accountId === workshopId ? syncBranchPlanFromAccountTx(tx, workshopId) : 0
}

/**
 * Şube onaylanırken yalnız `approvalStatus` değişir; paket alanları hesap
 * atölyesinden yeniden kopyalanır (şubenin kendi denemesi/dönemi başlatılmaz).
 */
export async function approveBranchInheritingPlanTx(
  tx: Prisma.TransactionClient,
  branchId: string,
  accountId: string,
): Promise<void> {
  const account = await tx.workshop.findUnique({
    where: { id: accountId },
    select: {
      planTier: true,
      subscriptionStatus: true,
      billingCycle: true,
      currentPeriodEnd: true,
      trialStartedAt: true,
      trialEndsAt: true,
    },
  })
  if (!account) throw new Error("WORKSHOP_MISSING")
  await tx.workshop.update({ where: { id: branchId }, data: { ...account, approvalStatus: "approved" } })
}
