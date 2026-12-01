import {
  AccountDeactivatedError,
  InternalWorkshopAccessError,
  PasswordChangeRequiredError,
  UnauthenticatedError,
  assertPasswordChanged,
} from "@/lib/auth-errors"

/**
 * Kapı-sonucu sözleşme testlerinin (#1225, #1280) ortak sahteleri.
 *
 * `installGateMocks(mock)` her test dosyasının EN ÜSTÜNDE, action modülleri
 * `await import(...)` ile yüklenmeden önce çağrılır. Çağrı dosya başına
 * tekrarlanır (modül önbelleği bu dosyayı bir kez değerlendirir): araya başka
 * bir test dosyası aynı modülü farklı sahteyle kaydetmiş olabilir, `mock.module`
 * süreç geneli ve kalıcıdır (repo-guardrails §7).
 *
 * Kapsam: `@/lib/auth` (kapı `gateState.error` doluysa onu fırlatır), `@/lib/db`
 * (her çağrı `writes`a yazılır, `null` döner), `next/cache`, `@/lib/audit`,
 * `@/lib/cashbox/recalc` ve `server-only`. Kendi test dosyası olan bir modül
 * buraya EKLENMEZ — `src/lib/test-mock-isolation.test.ts` bu dosyayı da tarar.
 * `@/lib/feature-auth` ve onu saran `cashbox`/`technician` modülleri sahtelenmez:
 * sahte `@/lib/auth` üzerinden çözülürler.
 */

export const gateState: { error: Error | null } = { error: null }
export const writes: string[] = []

export function resetGateMocks() {
  gateState.error = null
  writes.length = 0
}

const sessionUser = {
  id: "u1",
  workshopId: "ws-1",
  role: "owner",
  name: "Test",
  email: "test@example.com",
}
const session = { user: sessionUser, workshop: { id: "ws-1", planTier: "pro" } }

async function gate() {
  if (gateState.error) throw gateState.error
  return session
}

const prismaProxy = new Proxy(
  {},
  {
    get: (_t, model) => {
      if (model === "$transaction") {
        return async (arg: unknown) => {
          writes.push("$transaction")
          return typeof arg === "function" ? (arg as (tx: unknown) => unknown)(prismaProxy) : []
        }
      }
      return new Proxy(
        {},
        {
          get: (_m, op) => async () => {
            writes.push(`${String(model)}.${String(op)}`)
            return null
          },
        }
      )
    },
  }
)

/**
 * `bun:test`in `mock` nesnesi parametre olarak alınır: bu dosya `*.test.ts` olmadığı
 * için `tsc` kapsamında ve repoda bun tipleri yok.
 */
type ModuleMocker = { module(specifier: string, factory: () => Record<string, unknown>): unknown }

export function installGateMocks(mock: ModuleMocker) {
  mock.module("server-only", () => ({}))
  mock.module("@/lib/auth", () => ({
    AccountDeactivatedError,
    InternalWorkshopAccessError,
    PasswordChangeRequiredError,
    UnauthenticatedError,
    assertPasswordChanged,
    getCurrentUser: async () => sessionUser,
    requireIdentity: async () => sessionUser,
    requireAuth: async () => sessionUser,
    isAuthenticated: async () => true,
    getCurrentUserWithWorkshop: async () => session,
    requireWritableWorkshop: gate,
    requireFeatureWorkshop: gate,
    requireWritableFeatureWorkshop: gate,
    assertWorkshopAccess: <T extends { workshopId: string }>(record: T | null) => record,
  }))
  mock.module("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }))
  mock.module("@/lib/audit", () => ({ AuditLogAction: async () => {} }))
  mock.module("@/lib/cashbox/recalc", () => ({ recalcOrderPayment: async () => null }))
  mock.module("@/lib/db", () => ({ prisma: prismaProxy }))
}
