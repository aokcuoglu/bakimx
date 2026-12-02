/**
 * Şeffaf `mock.module` (#1288) — gerçek testi olan bir modülü sahtelemenin tek güvenli yolu.
 *
 * `mock.module` süreç geneli ve KALICIDIR (repo-guardrails §7): sahte, dosya bittikten
 * sonra da modül olarak kalır ve sonra koşan, o modülün GERÇEĞİNİ test eden dosyalar onu
 * alır. Burada sahte yalnız bu dosyanın testleri koşarken (`beforeEach` → `afterAll`)
 * etkindir; diğer her an her dışa aktarım gerçek modüle devreder.
 *
 * Kullanım — dosyanın EN ÜSTÜNDE, sahtelenen modülü kullanan kod `await import(...)` ile
 * yüklenmeden önce:
 *
 *   await installTransparentMock(mock, "@/lib/auth", { getCurrentUser: async () => user }, { beforeEach, afterAll })
 *
 * `fake`te olmayan dışa aktarımlar her zaman gerçeğe gider; `fake`teki işlevler yalnız
 * etkinken sahte çalışır. `@/lib/db` gibi birçok dosyada sahtelenen altyapı için değil,
 * işlev dışa aktaran modüller içindir (Prisma istemcisi için bkz. gate-action-mocks.ts).
 *
 * Sınırlar (inceleme, #1288 / #1296):
 * - "Gerçek" = belirteç İLK kurulduğunda kayıtlı modül. Daha önce koşan bir dosya aynı
 *   belirteci ham `mock.module` ile sahtelediyse yakalanan o sahtedir. Sıra duyarlılığı
 *   ilke olarak hâlâ bir sınırdır; ama ham `@/lib/session` sahtesi kalmadı, aynı belirteci
 *   şeffaf kurup ham sahtelemek `test-mock-isolation.test.ts` ile yasak ve eksik
 *   yakalanmış bir sahte artık sessizce değil, aşağıdaki denetimle yüksek sesle düşer.
 * - Yakalanan modülde işlev karşılığı olmayan ya da işlev olmayan `fake` anahtarı artık
 *   fırlatır (sabit değer olarak sessizce yazılmaz): bun yüklenmiş bir modüle yeni dışa
 *   aktarım adı eklemediği için böyle bir sahte HİÇ uygulanmayabilirdi.
 * - Pencere ilk `beforeEach`te açılır: içe aktarma anındaki ya da `beforeAll` içindeki
 *   çağrılar gerçek modüle gider.
 */

type Fn = (...args: unknown[]) => unknown
type ModuleMocker = { module(specifier: string, factory: () => Record<string, unknown>): unknown }
type Hook = (fn: () => void) => unknown

// Gerçek dışa aktarımlar bir kez, ilk sahte kurulmadan ÖNCE kopyalanır; sonraki
// dosyalarda `import` zaten (şeffaf) sahteyi döndürür.
const realModules = new Map<string, Record<string, unknown>>()

export async function installTransparentMock(
  mock: ModuleMocker,
  specifier: string,
  fake: Record<string, unknown>,
  hooks: { beforeEach: Hook; afterAll: Hook }
) {
  let realModule = realModules.get(specifier)
  if (!realModule) {
    realModule = { ...(await import(specifier)) } as Record<string, unknown>
    realModules.set(specifier, realModule)
  }
  const captured: Record<string, unknown> = realModule
  let active = false

  const exports: Record<string, unknown> = { ...captured }
  for (const [name, fakeValue] of Object.entries(fake)) {
    const realValue = captured[name]
    if (typeof realValue !== "function") {
      throw new Error(
        `transparent-mock: ${specifier} modülünde ${name} adlı işlev dışa aktarımı yok — sahte uygulanamaz`
      )
    }
    if (typeof fakeValue !== "function") {
      throw new Error(`transparent-mock: ${specifier} için ${name} sahtesi bir işlev olmalı`)
    }
    exports[name] = (...args: unknown[]) =>
      active ? (fakeValue as Fn)(...args) : (realValue as Fn)(...args)
  }
  mock.module(specifier, () => exports)

  hooks.beforeEach(() => {
    active = true
  })
  hooks.afterAll(() => {
    active = false
  })
}
