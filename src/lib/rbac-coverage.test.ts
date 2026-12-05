import { expect, test } from "bun:test"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

/**
 * #183 — yetki kapısı KAPSAM testi.
 *
 * `requireWritableWorkshop(permission)` imzası zorunlu olduğu için var olan çağrı
 * yerleri derleyici tarafından korunuyor. Korunmayan tek şey, kapıyı HİÇ
 * çağırmayan yeni bir action: `requireAuth()` ile yazan bir fonksiyon sessizce
 * hem rol kapısını hem plan yazma kilidini atlar. Bu testin yakaladığı budur.
 *
 * Yeni bir muafiyet gerekiyorsa ALLOWLIST'e gerekçesiyle eklenir — bilinçli bir
 * karar olsun, fark edilmeden geçmesin.
 */

const APP_DIR = join(import.meta.dir, "..", "app")

/** Kapıdan bilerek muaf mutasyonlar. Anahtar: "dosya::fonksiyon". */
const ALLOWLIST = new Map<string, string>([
  [
    "(app)/billing/actions.ts::createBillingOrder",
    "Satın alma planı bitmiş atölyenin işi; plan yazma kilidi uygulanamaz. Rol kapısı roleCan ile elde yapılır.",
  ],
  [
    "(app)/billing/actions.ts::cancelPendingBillingOrder",
    "Bekleyen ödeme plan kilidindeyken de iptal edilebilir; billing.manage rol kapısı action içinde uygulanır.",
  ],
  [
    "(app)/intakes/delivery-actions.ts::requestDeliveryOtpAction",
    "Teslim akışı plan kilidi altında da tamamlanmalı. Rol kapısı assertCan ile elde yapılır.",
  ],
  [
    "(app)/intakes/delivery-actions.ts::verifyDeliveryOtpAction",
    "Teslim akışı plan kilidi altında da tamamlanmalı. Rol kapısı assertCan ile elde yapılır.",
  ],
  [
    "(app)/settings/actions.ts::getWorkshopSettings",
    "Okuma yolu; ayar satırı yoksa varsayılanı bir kez oluşturur. Yetki gerektirmez.",
  ],
  [
    "invite/[token]/actions.ts::acceptInviteAction",
    "Daveti kabul eden kullanıcı henüz atölye üyesi değildir; rol kapısı uygulanamaz.",
  ],
  [
    "invite/sales/[token]/actions.ts::acceptSalesAdvisorInvite",
    "Satış danışmanı davetini kabul eden kişi henüz kullanıcı değildir; tek kullanımlık token ve transaction kapısı kimliği kurar.",
  ],
  [
    "(app)/account/actions.ts::changeOwnPasswordAction",
    "Kendi şifresini değiştirme kimlik işlemidir, izin gerektirmez. Kapı geçici şifreli kullanıcıyı reddettiği için (assertPasswordChanged) buradan geçseydi kilit hiç açılamazdı; mevcut şifre bcrypt ile ayrıca doğrulanır.",
  ],
  [
    "(app)/account/actions.ts::updateOwnProfileAction",
    "Kendi ad-soyadını güncelleme kişisel kimlik işlemidir; her rol yapabilmeli ve plan kilidi altında da çalışması doğru davranış.",
  ],
])

const MUTATION = /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/
const GATES = ["requireWritableWorkshop(", "requireWritableFeatureWorkshop("]

function actionFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) actionFiles(full, acc)
    else if (entry.endsWith("actions.ts")) acc.push(full)
  }
  return acc
}

test("yazma yapan her server action yetki kapısından geçer", () => {
  const ungated: string[] = []

  for (const file of actionFiles(APP_DIR)) {
    const rel = file.slice(APP_DIR.length + 1)
    // /admin kendi ayrı yetki modeline sahip (platform yöneticisi, kiracı değil).
    if (rel.startsWith("admin/")) continue
    const source = readFileSync(file, "utf8")

    for (const block of source.split("\nexport async function ").slice(1)) {
      const name = block.split("(")[0]
      if (!MUTATION.test(block)) continue
      if (GATES.some((gate) => block.includes(gate))) continue
      if (ALLOWLIST.has(`${rel}::${name}`)) continue
      ungated.push(`${rel}::${name}`)
    }
  }

  expect(ungated).toEqual([])
})

test("allowlist'teki her muafiyetin gerekçesi yazılı", () => {
  for (const [key, reason] of ALLOWLIST) {
    expect(reason.length).toBeGreaterThan(20)
    expect(key).toContain("::")
  }
})

/**
 * #1228 — şube-güvenli okuma kapısı KAPSAM testi.
 *
 * Çıplak `requireAuth()` bayat kapalı-şube oturumunu reddetmez: çözümleme ev
 * atölyesine düştüğü için action sessizce BAŞKA şubenin verisini okur/yazar.
 * Şubeye özel veri dokunan her `"use server"` export'u şu kapılardan birinden
 * geçer: `requireBranchAuth()`, `getCurrentUserWithWorkshop()`, ya da onları
 * saran `requireFeatureWorkshop` / `requireWritableWorkshop` /
 * `requireWritableFeatureWorkshop`. Yerel `requireAuth()` sarmalayıcısı da kabul
 * edilir; dürüstlüğü (`requireFeatureWorkshop`'a devretmesi) aşağıda ayrıca taranır.
 *
 * Bilinçli istisna `BRANCH_AUTH_ALLOWLIST`'e gerekçesiyle girer.
 */

/** Şube-güvenli kapıdan bilerek muaf export'lar. Anahtar: "dosya::fonksiyon". */
const BRANCH_AUTH_ALLOWLIST = new Map<string, string>([
  [
    "(app)/account/actions.ts::changeOwnPasswordAction",
    "Kendi şifresini değiştirme kimlik işlemidir (requireIdentity); şubeye özel veri okumaz/yazmaz.",
  ],
  [
    "(app)/account/actions.ts::updateOwnProfileAction",
    "Kendi ad-soyadını güncelleme kimlik işlemidir (requireIdentity); şubeye özel veri okumaz/yazmaz.",
  ],
  [
    "(app)/account/actions.ts::addOwnEmailAction",
    "Kendi e-postasını ekleme/doğrulama kimlik işlemidir (requireIdentity); şubeye özel veri okumaz/yazmaz, hedef her zaman oturum kullanıcısıdır.",
  ],
  [
    "(app)/account/actions.ts::resendOwnEmailVerificationAction",
    "Kendi e-postasını ekleme/doğrulama kimlik işlemidir (requireIdentity); şubeye özel veri okumaz/yazmaz, hedef her zaman oturum kullanıcısıdır.",
  ],
  [
    "(app)/account/actions.ts::cancelOwnEmailVerificationAction",
    "Kendi e-postasını ekleme/doğrulama kimlik işlemidir (requireIdentity); şubeye özel veri okumaz/yazmaz, hedef her zaman oturum kullanıcısıdır.",
  ],
  [
    "(site)/(auth)/login/actions.ts::loginAction",
    "Giriş öncesi işlem; henüz oturum ve şube bağlamı yoktur.",
  ],
  [
    "(site)/(auth)/login/actions.ts::logoutAction",
    "Çıkış bayat kapalı-şube oturumunda da çalışmalı; kurtarma yolunun kendisidir.",
  ],
  [
    "(app)/data.ts::getAppData",
    "Layout verisi getCurrentUser kullanır ve bayat kapalı-şube oturumunu kendisi toparlar (#1210).",
  ],
  [
    "invite/[token]/actions.ts::acceptInviteAction",
    "Daveti kabul eden kullanıcı henüz atölye üyesi değildir; kimlik tek kullanımlık token ile kurulur.",
  ],
  [
    "invite/sales/[token]/actions.ts::acceptSalesAdvisorInvite",
    "Satış danışmanı daveti üyelik öncesidir; kimlik tek kullanımlık token ile kurulur.",
  ],
  [
    "actions/marketing-conversions.ts::claimMarketingConversions",
    "Yalnız sahip claim eder; bayat kapalı-şube oturumu canClaimMarketingConversions içinde sessizce reddedilir.",
  ],
  [
    "(app)/parts/labor-actions.ts::resolveLaborUniqueMessage",
    "Saf yardımcı; Prisma hatasını kullanıcı iletisine çevirir, veri okumaz/yazmaz.",
  ],
])

const BRANCH_SAFE_GATES = [
  "requireBranchAuth(",
  "getCurrentUserWithWorkshop(",
  "requireFeatureWorkshop(",
  "requireWritableWorkshop(",
  "requireWritableFeatureWorkshop(",
  "requireAuth(",
]

const SRC_DIR = join(import.meta.dir, "..")

/** Dosya başı yönergesi: önündeki boş satır/yorumlara ve iki tırnak biçimine toleranslı. */
const USE_SERVER_DIRECTIVE = /^(?:\s+|\/\/[^\n]*(?:\n|$)|\/\*[^]*?\*\/)*["']use server["']/

function serverActionFiles(dir: string = APP_DIR, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) serverActionFiles(full, acc)
    else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts")) {
      const rel = full.slice(APP_DIR.length + 1)
      // /admin kendi ayrı yetki modeline sahip (platform yöneticisi, kiracı değil).
      if (rel.startsWith("admin/")) continue
      if (USE_SERVER_DIRECTIVE.test(readFileSync(full, "utf8"))) acc.push(full)
    }
  }
  return acc
}

/** "use server" modülündeki export'lar: ad → gövde (sonraki üst düzey export'a kadar). */
function exportedActionBlocks(source: string): { name: string; block: string }[] {
  const starts = /\nexport (?:async function (\w+)|const (\w+) = cache\(async function)/g
  const found: { name: string; index: number }[] = []
  for (const m of source.matchAll(starts)) found.push({ name: m[1] ?? m[2], index: m.index })
  return found.map((f, i) => ({ name: f.name, block: source.slice(f.index, found[i + 1]?.index ?? source.length) }))
}

/** `@/lib/auth`'tan (statik ya da dinamik) içe aktarılan adlar. */
function namesImportedFromLibAuth(source: string): string[] {
  const names: string[] = []
  const patterns = [
    /import\s*(?:type\s*)?\{([^{}]*)\}\s*from\s*["']@\/lib\/auth["']/g,
    /\{([^{}]*)\}\s*=\s*await\s+import\(\s*["']@\/lib\/auth["']\s*\)/g,
  ]
  for (const pattern of patterns) {
    for (const m of source.matchAll(pattern)) {
      for (const part of m[1].split(",")) {
        const name = part.trim().split(/\s+as\s+|\s*:\s*/)[0]?.trim()
        if (name) names.push(name)
      }
    }
  }
  return names
}

test("use server modülü çıplak requireAuth'u @/lib/auth'tan içe aktarmaz (#1228)", () => {
  const offenders: string[] = []
  for (const file of serverActionFiles()) {
    const source = readFileSync(file, "utf8")
    if (namesImportedFromLibAuth(source).includes("requireAuth")) offenders.push(file.slice(APP_DIR.length + 1))
    // `import("@/lib/auth")` sonucunu ad vermeden kullanmak (`auth.requireAuth()`) da çıplak kapıdır.
    if (/\.requireAuth\(/.test(source)) offenders.push(`${file.slice(APP_DIR.length + 1)} (.requireAuth())`)
  }
  expect(offenders).toEqual([])
})

test("her export edilen server action şube-güvenli kapıdan geçer (#1228)", () => {
  const ungated: string[] = []
  for (const file of serverActionFiles()) {
    const rel = file.slice(APP_DIR.length + 1)
    for (const { name, block } of exportedActionBlocks(readFileSync(file, "utf8"))) {
      if (BRANCH_SAFE_GATES.some((gate) => block.includes(gate))) continue
      if (BRANCH_AUTH_ALLOWLIST.has(`${rel}::${name}`)) continue
      ungated.push(`${rel}::${name}`)
    }
  }
  expect(ungated).toEqual([])
})

test("use server modülünde taranamayan export biçimi yok (#1228)", () => {
  // Ayırıcı yalnız `export async function` ve `export const x = cache(async function`
  // görür; başka bir export biçimi kapı taramasından sessizce kaçardı.
  const allowed = /^export (?:async function \w+|const \w+ = cache\(async function|type |interface )/
  const unscannable: string[] = []
  for (const file of serverActionFiles()) {
    const rel = file.slice(APP_DIR.length + 1)
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (line.startsWith("export ") && !allowed.test(line)) unscannable.push(`${rel}: ${line.trim()}`)
    }
  }
  expect(unscannable).toEqual([])
})

test("yerel requireAuth sarmalayıcıları şube-güvenli kapıya devreder (#1228)", () => {
  const dishonest: string[] = []
  for (const file of serverActionFiles()) {
    const source = readFileSync(file, "utf8")
    const local = source.match(/(?:^|\n)async function requireAuth\(\)[^]*?\n\}/)
    if (local && !local[0].includes("requireFeatureWorkshop(")) dishonest.push(file.slice(APP_DIR.length + 1))
  }
  // Paylaşılan sarmalayıcı: cashbox/technician `featureAuth(…)`'tan türer.
  const shared = readFileSync(join(SRC_DIR, "lib", "feature-auth.ts"), "utf8")
  const method = shared.match(/async requireAuth\(\)[^]*?\n {4}\}/)
  if (!method || !method[0].includes("requireFeatureWorkshop(")) dishonest.push("lib/feature-auth.ts")
  for (const rel of ["cashbox/feature-auth.ts", "technician/feature-auth.ts"]) {
    const source = readFileSync(join(SRC_DIR, "lib", rel), "utf8")
    if (!/export const \{[^}]*\brequireAuth\b[^}]*\} = featureAuth\(/.test(source)) dishonest.push(`lib/${rel}`)
  }
  expect(dishonest).toEqual([])
})

const HONEST_REQUIRE_AUTH_SOURCES = new Set(["@/lib/cashbox/feature-auth", "@/lib/technician/feature-auth"])

/** Dosyadaki `requireAuth` bağlarının sorunları; boş dizi = kaynak kanıtlı (#1228). */
function requireAuthBindingProblems(source: string): string[] {
  const problems: string[] = []
  const specifiers = [
    ...source.matchAll(/import\s*\{[^{}]*\brequireAuth\b[^{}]*\}\s*from\s*["']([^"']+)["']/g),
    ...source.matchAll(/\{[^{}]*\brequireAuth\b[^{}]*\}\s*=\s*await\s+import\(\s*["']([^"']+)["']\s*\)/g),
  ].map((m) => m[1])
  for (const specifier of specifiers) {
    if (!HONEST_REQUIRE_AUTH_SOURCES.has(specifier)) problems.push(`requireAuth ← ${specifier}`)
  }
  // Sarmalayıcı denetiminden kaçan bağlar ve `@/lib/auth`'u ad alanı olarak almak.
  if (/\b(?:const|let|var)\s+requireAuth\b/.test(source)) problems.push("const/let/var requireAuth")
  if (/(?<!async )\bfunction\s+requireAuth\b/.test(source)) problems.push("async olmayan function requireAuth")
  if (/import\s*\*\s*as\s+\w+\s*from\s*["']@\/lib\/auth["']/.test(source)) problems.push('import * from "@/lib/auth"')
  if (/(?:const|let|var)\s+\w+\s*=\s*await\s+import\(\s*["']@\/lib\/auth["']/.test(source)) {
    problems.push('await import("@/lib/auth") ad alanı olarak')
  }
  // Çağrı varsa kaynağı kanıtlanmalı: dürüst içe aktarma ya da doğrulanmış yerel sarmalayıcı.
  if (/(?<![.\w])requireAuth\(/.test(source)) {
    const local = source.match(/(?:^|\n)async function requireAuth\(\)[^]*?\n\}/)
    const honestLocal = !!local && local[0].includes("requireFeatureWorkshop(")
    if (specifiers.length === 0 && !honestLocal) problems.push("requireAuth() kaynağı kanıtsız")
  }
  return problems
}

test("use server modülleri requireAuth'u yalnız dürüst sarmalayıcılardan alır (#1228)", () => {
  const unknown: string[] = []
  for (const file of serverActionFiles()) {
    const rel = file.slice(APP_DIR.length + 1)
    for (const problem of requireAuthBindingProblems(readFileSync(file, "utf8"))) unknown.push(`${rel}: ${problem}`)
  }
  expect(unknown).toEqual([])
})

test("şube kapısı tarayıcısı kendi kör noktalarını yakalar (#1228)", () => {
  expect(USE_SERVER_DIRECTIVE.test("// açıklama\n\n/* blok */\n'use server'\n")).toBe(true)
  expect(USE_SERVER_DIRECTIVE.test('"use server"\n')).toBe(true)
  expect(USE_SERVER_DIRECTIVE.test('import x from "y"\n"use server"\n')).toBe(false)

  const honestLocal = 'async function requireAuth() {\n  return (await requireFeatureWorkshop("cashbox")).user\n}\nconst u = await requireAuth()'
  expect(requireAuthBindingProblems(honestLocal)).toEqual([])
  expect(requireAuthBindingProblems('const { requireAuth } = await import("@/lib/cashbox/feature-auth")\nawait requireAuth()')).toEqual([])
  expect(requireAuthBindingProblems("async function requireAuth() {\n  return getCurrentUser()\n}\nawait requireAuth()")).toEqual([
    "requireAuth() kaynağı kanıtsız",
  ])
  expect(requireAuthBindingProblems("const requireAuth = getCurrentUser\nawait requireAuth()")).toContain("const/let/var requireAuth")
  expect(requireAuthBindingProblems('import * as auth from "@/lib/auth"')).toEqual(['import * from "@/lib/auth"'])
  expect(requireAuthBindingProblems('const auth = await import("@/lib/auth")')).toEqual(['await import("@/lib/auth") ad alanı olarak'])
  expect(requireAuthBindingProblems('import { requireAuth } from "@/lib/auth"\nawait requireAuth()')).toEqual([
    "requireAuth ← @/lib/auth",
  ])
})

test("BRANCH_AUTH_ALLOWLIST gerekçeli ve bayat anahtar içermez (#1228)", () => {
  const live = new Set<string>()
  for (const file of serverActionFiles()) {
    const rel = file.slice(APP_DIR.length + 1)
    for (const { name } of exportedActionBlocks(readFileSync(file, "utf8"))) live.add(`${rel}::${name}`)
  }
  for (const [key, reason] of BRANCH_AUTH_ALLOWLIST) {
    expect(reason.length).toBeGreaterThan(20)
    expect(live.has(key)).toBe(true)
  }
})
