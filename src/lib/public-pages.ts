// Pages served on the landing host (bakimx.com) without a session. The
// middleware imports this predicate; `src/lib/app-route-segments.test.ts`
// asserts that every page under `src/app/(site)` passes it — since #1158 a
// landing page missing from this list 404s on the landing host while it still
// works on the single-host dev setup.
//
// /admin-login: platform personelinin Google SSO kapısı (BAK-94). Oturum
// AÇMADAN erişilebilmesi gerekir, yani public; konsolun kendisi (`/admin`)
// yönetici olmayana 404 vermeye devam eder.
export const PUBLIC_EXACT: ReadonlySet<string> = new Set(["/", "/login", "/admin-login", "/forgot-password", "/register", "/privacy", "/terms", "/kvkk", "/acik-riza", "/fiyatlar", "/oto-servis-programi", "/dijital-arac-kabul", "/is-emri-programi", "/karsilastir/defter-excel-oto-servis-programi", "/blog", "/contact-us", "/status", "/kilavuz", "/design", "/robots.txt", "/sitemap.xml", "/llms.txt", "/opengraph-image", "/twitter-image"])
// /payment/result: TAMI 3DS/callback tarayıcıyı oturumsuz (public checkout) da
// buraya 303'ler; sonuç DB'den okunur, tenant sızıntısı yok (bkz. result/page.tsx).
// /w/<kod>: İş yeri özel giriş ekranı (BAK-38) — e-postasız kullanıcı için tenant seçimi.
// /confirm-email/<token>: ekip üyesine eklenen e-postanın doğrulama sayfası (#1447) —
// e-postadaki bağlantı oturumsuz açılır; onay yalnız sayfadaki POST ile.
// /destek/<token>: canlı destek "sohbete dön" bağlantısı (BAK-99) — e-postadaki
// bağlantı oturumsuz bir tarayıcıda açılır, auth kapısına takılırsa asla açılmaz.
export const PUBLIC_PREFIX: readonly string[] = ["/s/", "/p/", "/w/", "/invite/", "/register/", "/demo", "/satin-al", "/payment", "/reset-password/", "/confirm-email/", "/destek/", "/rehber/", "/blog/"]

export function isPublicPage(pathname: string): boolean {
  return PUBLIC_EXACT.has(pathname) || PUBLIC_PREFIX.some((p) => pathname.startsWith(p))
}
