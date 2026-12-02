import { Prisma } from "@prisma/client"
import { serializeAddonCancellations, type AddonCancellationEntry } from "./addon-cancellation"

/** Json sütun değeri: boş liste `NULL` olarak yazılır (cron süzgeci `not: DbNull`). */
export function addonCancellationsColumn(
  entries: readonly AddonCancellationEntry[],
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return entries.length > 0 ? (serializeAddonCancellations(entries) as unknown as Prisma.InputJsonValue) : Prisma.DbNull
}
