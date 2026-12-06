/**
 * Kapı-sonucu sözleşme testlerinin (#1225, #1280) ortak sahteleri.
 *
 * Kullanım — her test dosyasının EN ÜSTÜNDE, action modülleri `await import(...)`
 * ile yüklenmeden önce:
 *
 *   await installGateMocks(mock, { beforeEach, afterAll })
 *
 * `mock.module` süreç geneli ve KALICIDIR (repo-guardrails §7): sahte bu dosya
 * bittikten sonra da `@/lib/auth` / `@/lib/db` olarak kalır ve sonra koşan, o
 * modülün GERÇEĞİNİ test eden dosyalar (`auth-password-gate.test.ts`,
 * `auth-session-errors.test.ts`, `auth-stale-closed-session.test.ts` …) onu alır.
 * Bu yüzden sahteler ŞEFFAFTIR: kurulumdan önce gerçek modülün dışa aktarımları
 * kopyalanır ve sahte yalnız bir kapı testi koşarken (`beforeEach` → `active`,
 * dosyanın `afterAll`ı → pasif) kendi davranışını gösterir; diğer her an her
 * çağrıyı gerçek modüle devreder.
 *
 * Opt-in ikinci kullanım (#1510): kapıdan GEÇEN testler (`settings/team/locked-actor.test.ts`)
 * `sessionPatch` ile oturum kullanıcısını (ör. `{ role: "manager" }`) ve `dbResponses` ile
 * kaydedicinin `"user.findFirst"` gibi anahtarlara verdiği yanıtları kurar; kilit sorgusu
 * (`$queryRaw`) çağrılabilir ve boş döner. Yazma çağrıları yine `writes`a düşer, paylaşımlı
 * DB'ye hiçbir şey gitmez. İkisi de her testten önce sıfırlanır; kapı-sonucu testleri bunlara
 * dokunmaz.
 *
 * Kapsam bilerek dar: kapı testleri kapıdan HİÇ geçmez (her test
 * `gateState.error` kurar), yani yalnız kapının kendisi (`@/lib/auth`) ve
 * güvenlik ağı olarak veritabanı (`@/lib/db` — kapı yanlışlıkla geçerse yazma
 * paylaşımlı DB'ye gitmesin, `writes`a düşsün) sahtelenir. `server-only` paket
 * işaretçisidir, test dosyası yoktur. `src/lib/test-mock-isolation.test.ts` bu
 * dosyayı da tarar.
 */

export const gateState: { error: Error | null } = { error: null }
export const writes: string[] = []
/**
 * Opt-in (#1510): kapıdan GEÇEN testler için. `sessionPatch` oturum kullanıcısının
 * üstüne yazılır (ör. `{ role: "manager" }`); `dbResponses` kaydedicinin
 * `"user.findFirst"` gibi anahtarlara verdiği yanıtları kurar (varsayılan `null`).
 * İkisi de her testten önce sıfırlanır; kapı-sonucu testleri bunlara dokunmaz.
 */
export const sessionPatch: Record<string, unknown> = {}
export const dbResponses = new Map<string, (args: unknown) => unknown>()

let active = false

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
  return Object.keys(sessionPatch).length > 0 ? { ...session, user: { ...sessionUser, ...sessionPatch } } : session
}

type Fn = (...args: unknown[]) => unknown

/** Kapı testi koşarken sahte, diğer her an gerçek modülün aynı adlı dışa aktarımı. */
function delegate(fake: Fn, realModule: Record<string, unknown>, name: string): Fn {
  const realFn = realModule[name]
  if (typeof realFn !== "function") throw new Error(`gate-action-mocks: gerçek modülde ${name} yok`)
  return (...args) => (active ? fake(...args) : (realFn as Fn)(...args))
}

const recorder: object = new Proxy(
  {},
  {
    get: (_t, model) => {
      // Kilit sorgusu (`SELECT … FOR UPDATE`) yazma değildir; etiketli şablon olarak çağrılır.
      if (model === "$queryRaw") return async () => []
      if (model === "$transaction") {
        return async (arg: unknown) => {
          writes.push("$transaction")
          return typeof arg === "function" ? (arg as (tx: unknown) => unknown)(recorder) : []
        }
      }
      return new Proxy(
        {},
        {
          get: (_m, op) => async (args: unknown) => {
            const key = `${String(model)}.${String(op)}`
            writes.push(key)
            return dbResponses.get(key)?.(args) ?? null
          },
        }
      )
    },
  }
)

/** Kapı testi koşarken `writes`a yazan kaydedici, diğer her an gerçek istemci. */
function transparentPrisma(realPrisma: object): object {
  return new Proxy(realPrisma, {
    get: (target, prop) => {
      if (active) return Reflect.get(recorder, prop)
      const value = Reflect.get(target, prop)
      return typeof value === "function" ? value.bind(target) : value
    },
  })
}

let real: { auth: Record<string, unknown>; db: Record<string, unknown> } | null = null

/**
 * `bun:test`in `mock`, `beforeEach` ve `afterAll`ı parametre olarak alınır: bu dosya
 * `*.test.ts` olmadığı için `tsc` kapsamında ve repoda bun tipleri yok.
 */
type ModuleMocker = { module(specifier: string, factory: () => Record<string, unknown>): unknown }
type Hook = (fn: () => void) => unknown

export async function installGateMocks(mock: ModuleMocker, hooks: { beforeEach: Hook; afterAll: Hook }) {
  // Gerçek dışa aktarımlar bir kez, ilk sahte kurulmadan ÖNCE kopyalanır; sonraki
  // dosyalarda `import` zaten sahteyi döndürür.
  real ??= {
    auth: { ...(await import("@/lib/auth")) },
    db: { ...(await import("@/lib/db")) },
  }
  const { auth, db } = real

  mock.module("server-only", () => ({}))
  mock.module("@/lib/auth", () => ({
    ...auth,
    getCurrentUser: delegate(async () => sessionUser, auth, "getCurrentUser"),
    requireIdentity: delegate(async () => sessionUser, auth, "requireIdentity"),
    requireAuth: delegate(async () => sessionUser, auth, "requireAuth"),
    isAuthenticated: delegate(async () => true, auth, "isAuthenticated"),
    getCurrentUserWithWorkshop: delegate(async () => session, auth, "getCurrentUserWithWorkshop"),
    requireWritableWorkshop: delegate(gate, auth, "requireWritableWorkshop"),
    requireFeatureWorkshop: delegate(gate, auth, "requireFeatureWorkshop"),
    requireWritableFeatureWorkshop: delegate(gate, auth, "requireWritableFeatureWorkshop"),
    assertWorkshopAccess: delegate((record) => record, auth, "assertWorkshopAccess"),
  }))
  mock.module("@/lib/db", () => ({ ...db, prisma: transparentPrisma(db.prisma as object) }))

  hooks.beforeEach(() => {
    gateState.error = null
    writes.length = 0
    for (const key of Object.keys(sessionPatch)) delete sessionPatch[key]
    dbResponses.clear()
    active = true
  })
  hooks.afterAll(() => {
    active = false
    gateState.error = null
  })
}
