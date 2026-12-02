import { expect, test } from "bun:test"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"

/**
 * BAK-129 — `mock.module` sızıntısı KAPSAM testi.
 *
 * `bun test` tüm dosyaları TEK süreçte koşar ve `mock.module()` süreç geneli,
 * kalıcı bir kayıt yapar: geri alınamaz. Bir test dosyası X modülünü sahtelerse,
 * X'i asıl test eden dosya kendisinden SONRA çalıştığında gerçek modül yerine o
 * sahteyi alır ve düşer. Dosya sırası platforma göre değiştiği için hata
 * lokalde yeşil, CI'da kırmızı olur — 19-08'de `src/lib/push/send.test.ts` tam
 * olarak böyle düştü (`push-dispatch.test.ts` `@/lib/push/send`'i sahteliyordu).
 *
 * Kural: kendi test dosyası olan bir modülü `mock.module` ile sahteleme.
 * Sahtelemek yerine test edilen kodu ayır (bkz. `resolveTechnicianPushDelivery`).
 */

const SRC_DIR = import.meta.dir.replace(/\/lib$/, "")
const ROOT_DIR = join(SRC_DIR, "..")

/**
 * Sahteleme dışı bırakılan modüller. Anahtar: `"<modül>"` (tüm dosyalar için) ya da
 * `"<repo-göreli test dosyası>::<modül>"` (yalnız o dosya için); değer: gerekçe.
 */
const ALLOWLIST = new Map<string, string>([
  [
    "@/lib/db",
    "Prisma istemcisi altyapıdır, db.ts'in birim testi yok. Onu gerçek haliyle içe aktaranlar yalnız " +
      "env kapılı *.integration.test.ts dosyaları (DEMO_OCR_DB_TESTS / LITE_ANALYTICS_DB_TESTS) — " +
      "CI'da skip; açıldıklarında tek başına koşturulmalı, çünkü 30'dan fazla test @/lib/db'yi sahteliyor.",
  ],
  [
    "src/lib/testing/gate-action-mocks.ts::@/lib/auth",
    "Şeffaf sahte (#1280): gerçek dışa aktarımlar kurulumdan önce kopyalanır, sahte davranış yalnız " +
      "kapı testi koşarken (beforeEach → afterAll) geçerli, diğer her an gerçek modüle devreder. " +
      "Kapı testi auth-* testlerinden önce koşturularak doğrulandı.",
  ],
])

const MOCK_MODULE = /mock\.module\(\s*["']([^"']+)["']/g

function testFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) testFiles(full, acc)
    else if (entry.endsWith(".test.ts") || entry.endsWith(".test.tsx")) acc.push(full)
  }
  return acc
}

/**
 * Testlerin içe aktardığı ortak sahte kurulumları (`src/lib/testing/*.ts`, #1280):
 * `mock.module` çağrısı oradan da süreç geneline kaydolur, tarama dışında kalırsa
 * kural bir yardımcıya taşınarak sessizce atlanırdı.
 */
function sharedMockFiles(): string[] {
  const dir = join(SRC_DIR, "lib", "testing")
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((entry) => entry.endsWith(".ts") && !entry.endsWith(".test.ts"))
    .map((entry) => join(dir, entry))
}

/** Sahtelenen tanımlayıcıyı repo içi bir dosyaya çevirir; harici paket ise null. */
function resolveModule(specifier: string, fromFile: string): string | null {
  const base = specifier.startsWith("@/")
    ? join(SRC_DIR, specifier.slice(2))
    : specifier.startsWith(".")
      ? resolve(dirname(fromFile), specifier)
      : null
  if (!base) return null

  for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

/** `<modül>.test.ts` adlı test dosyası. */
function namedTestFile(modulePath: string): string | null {
  const stem = modulePath.replace(/\.tsx?$/, "")
  for (const candidate of [`${stem}.test.ts`, `${stem}.test.tsx`]) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

// Değer içe aktarımları: statik (`from "x"`, yan etki `import "x"`) ve dinamik
// (`import("x")`). `import type` modülü yüklemez, sayılmaz.
const STATIC_IMPORT = /^\s*import\s+(?!type\s)(?:[^"';]*?\s+from\s+)?["']([^"']+)["']/gm
const DYNAMIC_IMPORT = /\bimport\(\s*["']([^"']+)["']\s*\)/g

/** Dosyanın değer olarak içe aktardığı repo içi modüller (çözülmüş yol). */
function importedModules(file: string, source: string): Set<string> {
  const modules = new Set<string>()
  for (const re of [STATIC_IMPORT, DYNAMIC_IMPORT]) {
    for (const match of source.matchAll(re)) {
      const resolved = resolveModule(match[1], file)
      if (resolved) modules.add(resolved)
    }
  }
  return modules
}

/**
 * Modülü GERÇEK haliyle test eden dosyalar: `<modül>.test.ts` ve modülü doğrudan
 * (takma adla ya da göreli yolla, statik ya da `await import`) içe aktaran her test
 * dosyası — o modülü kendisi `mock.module` ile sahtelemiyorsa (o zaman sahteyi
 * kullanıyordur, gerçeği değil). `auth-password-gate.test.ts` `./auth`u böyle
 * yükler; yalnız ad eşlemesi `@/lib/auth`un üç testini görmüyordu (#1280).
 */
function realTestFiles(
  modulePath: string,
  index: { file: string; imports: Set<string>; mocks: Set<string> }[],
): string[] {
  const owners = new Set<string>()
  const named = namedTestFile(modulePath)
  if (named) owners.add(named)
  for (const entry of index) {
    if (entry.imports.has(modulePath) && !entry.mocks.has(modulePath)) owners.add(entry.file)
  }
  return [...owners]
}

test("hiçbir test, kendi test dosyası olan bir modülü mock.module ile sahtelemiyor", () => {
  const violations: string[] = []
  const tests = [...testFiles(join(ROOT_DIR, "src")), ...testFiles(join(ROOT_DIR, "scripts"))]
  const index = tests.map((file) => {
    const source = readFileSync(file, "utf8")
    const mocks = new Set<string>()
    for (const match of source.matchAll(MOCK_MODULE)) {
      const resolved = resolveModule(match[1], file)
      if (resolved) mocks.add(resolved)
    }
    return { file, imports: importedModules(file, source), mocks }
  })

  for (const file of [...tests, ...sharedMockFiles()]) {
    const source = readFileSync(file, "utf8")
    for (const match of source.matchAll(MOCK_MODULE)) {
      const specifier = match[1]
      const modulePath = resolveModule(specifier, file)
      if (!modulePath) continue
      if (ALLOWLIST.has(specifier) || ALLOWLIST.has(`${relative(ROOT_DIR, file)}::${specifier}`)) continue

      const owners = realTestFiles(modulePath, index).filter((owner) => owner !== file)
      if (owners.length > 0) {
        violations.push(
          `${relative(ROOT_DIR, file)} → mock.module("${specifier}") ` +
            `ama o modülün kendi testi var: ${owners.map((owner) => relative(ROOT_DIR, owner)).join(", ")}`,
        )
      }
    }
  }

  expect(violations).toEqual([])
})

test("allowlist'teki her muafiyetin gerekçesi yazılı", () => {
  for (const [specifier, reason] of ALLOWLIST) {
    expect(reason.length, `${specifier} gerekçesiz`).toBeGreaterThan(20)
  }
})

test("dosyaya özel her muafiyet hâlâ o dosyadaki bir mock.module çağrısına karşılık geliyor", () => {
  for (const key of ALLOWLIST.keys()) {
    if (!key.includes("::")) continue
    const [file, specifier] = key.split("::")
    const source = readFileSync(join(ROOT_DIR, file), "utf8")
    const specifiers = [...source.matchAll(MOCK_MODULE)].map((match) => match[1])
    expect(specifiers, `${key} artık sahtelenmiyor — muafiyeti kaldır`).toContain(specifier)
  }
})

/**
 * #1296 — aynı belirteç hem şeffaf kurulup hem ham `mock.module` ile sahtelenemez: ham
 * sahte süreç geneli kalıcıdır, şeffaf yardımcı da "gerçek"i ilk kurulduğunda yakalar;
 * karışırsa yakalanan o ham sahtedir ve gerçek modülü test eden dosyalar düşer.
 *
 * Kör noktalar: yalnız ilk iki argümanı düz `mock` ve sabit dize olan
 * `installTransparentMock(mock, "<belirteç>"` çağrısı görünür (satır kırılabilir);
 * belirteci değişkenle veren ya da `mock`u başka adla geçen çağrı kaçar. Yalnız test
 * dosyaları taranır, `src/lib/testing` yardımcıları değil.
 */
const TRANSPARENT_INSTALL = /installTransparentMock\(\s*mock\s*,\s*["']([^"']+)["']/g

test("şeffaf kurulan bir belirteç hiçbir test dosyasında ham mock.module ile sahtelenmiyor", () => {
  const tests = [...testFiles(join(ROOT_DIR, "src")), ...testFiles(join(ROOT_DIR, "scripts"))]
  const transparent = new Set<string>()
  for (const file of tests) {
    for (const match of readFileSync(file, "utf8").matchAll(TRANSPARENT_INSTALL)) transparent.add(match[1])
  }

  const violations: string[] = []
  for (const file of tests) {
    for (const match of readFileSync(file, "utf8").matchAll(MOCK_MODULE)) {
      const specifier = match[1]
      if (!transparent.has(specifier)) continue
      if (ALLOWLIST.has(specifier) || ALLOWLIST.has(`${relative(ROOT_DIR, file)}::${specifier}`)) continue
      violations.push(`${relative(ROOT_DIR, file)} → mock.module("${specifier}") ama aynı belirteç başka bir testte şeffaf kurulu`)
    }
  }

  expect(violations).toEqual([])
})
