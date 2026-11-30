import { Prisma } from "@prisma/client"
import { findAccountIdTx } from "./branch-plan-sync"

/**
 * Plan / ek özellik yazımlarında `Workshop` satır kilidi sırası (#1127):
 * HER ZAMAN önce hesap satırı, sonra şube satırları (sıralı id). Tüm yazıcılar
 * aynı sırayı izlediği için iki işlem birbirini ters sırada bekleyip deadlock'a
 * girmez. Sıra bozulursa (şube → hesap) eşzamanlı iki yazım kilitlenir.
 *
 * Varsayım: READ COMMITTED. Başka yerlerdeki örtük `updateMany` kilitleri de
 * yalnızca bu değişmez korunduğu sürece güvenlidir.
 *
 * `tx` gerçek bir işlem istemcisi olmak ZORUNDA (global prisma'da FOR UPDATE anlamsız).
 */
export async function lockAccountThenBranchesTx(
  tx: Prisma.TransactionClient,
  accountId: string,
  branchIds: readonly string[] = [],
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${accountId} FOR UPDATE`
  const others = [...new Set(branchIds)].filter((id) => id !== accountId).sort()
  if (others.length > 0) {
    await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id IN (${Prisma.join(others)}) ORDER BY id FOR UPDATE`
  }
}

/**
 * Verilen atölyenin (hesap ya da şube) hesap satırını, ardından kendisini kilitler.
 * Hesap id'sini döndürür; örgütü olmayan atölyede hesap kendisidir.
 */
export async function lockAccountOfWorkshopTx(tx: Prisma.TransactionClient, workshopId: string): Promise<string> {
  const accountId = (await findAccountIdTx(tx, workshopId)) ?? workshopId
  await lockAccountThenBranchesTx(tx, accountId, [workshopId])
  return accountId
}
