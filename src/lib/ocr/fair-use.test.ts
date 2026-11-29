import { describe, expect, test } from "bun:test"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import type { Prisma } from "@prisma/client"
import {
  OCR_FAIR_USE_EXCEEDED_CODE,
  countOcrFairUseScans,
  decideOcrFairUse,
  ocrFairUseExceededMessage,
  ocrFairUseNotice,
  ocrFairUseWarningThreshold,
  ocrFairUseScope,
  ocrFairUseWindow,
  summarizeOcrFairUse,
  type OcrFairUseClient,
} from "@/lib/ocr/fair-use"
import { ADDON_OCR_FAIR_USE_LIMIT } from "@/lib/plan"
import { ADDON_CATALOG } from "@/lib/plans-catalog"

const NOV = new Date("2026-11-15T09:00:00Z")

describe("ocrFairUseWindow — İstanbul takvim ayı (#1051)", () => {
  test("TR 1 Aralık 00:30 (UTC 30 Kasım 21:30) Aralık penceresine düşer", () => {
    const { monthStart, renewsAt } = ocrFairUseWindow(new Date("2026-11-30T21:30:00Z"))
    expect(monthStart.toISOString()).toBe("2026-11-30T21:00:00.000Z")
    expect(renewsAt.toISOString()).toBe("2026-12-31T21:00:00.000Z")
  })

  test("TR 30 Kasım 23:59:59 (UTC 20:59:59) hâlâ Kasım penceresidir", () => {
    const { monthStart, renewsAt } = ocrFairUseWindow(new Date("2026-11-30T20:59:59Z"))
    expect(monthStart.toISOString()).toBe("2026-10-31T21:00:00.000Z")
    expect(renewsAt.toISOString()).toBe("2026-11-30T21:00:00.000Z")
  })
})

describe("countOcrFairUseScans", () => {
  function fakeClient(result = 7) {
    const calls: Prisma.OcrLogCountArgs[] = []
    const db: OcrFairUseClient = {
      ocrLog: {
        count: async (args) => {
          calls.push(args)
          return result
        },
      },
    }
    return { db, calls }
  }

  test("yalnız hesabın şubelerinde, bu ayki, sağlayıcıya giden ruhsat okumalarını sayar", async () => {
    const { db, calls } = fakeClient(42)
    const used = await countOcrFairUseScans(["ws_a", "ws_b"], db, NOV)
    expect(used).toBe(42)
    expect(calls).toHaveLength(1)
    const { monthStart, renewsAt } = ocrFairUseWindow(NOV)
    expect(calls[0].where).toEqual({
      workshopId: { in: ["ws_a", "ws_b"] },
      scanType: "registration",
      cacheHit: false,
      createdAt: { gte: monthStart, lt: renewsAt },
    })
  })

  test("boş kapsamda sorgu atmadan 0 döner", async () => {
    const { db, calls } = fakeClient()
    expect(await countOcrFairUseScans([], db, NOV)).toBe(0)
    expect(calls).toHaveLength(0)
  })
})

test("ocrFairUseScope oturum atölyesini her zaman içerir, tekrarı atar", () => {
  expect(ocrFairUseScope("ws_a", ["ws_a", "ws_b"])).toEqual(["ws_a", "ws_b"])
  expect(ocrFairUseScope("ws_x", ["ws_a"])).toEqual(["ws_x", "ws_a"])
})

describe("summarizeOcrFairUse", () => {
  const cases: [number, { remaining: number; pct: number; exceeded: boolean }][] = [
    [0, { remaining: 1000, pct: 0, exceeded: false }],
    [799, { remaining: 201, pct: 80, exceeded: false }],
    [800, { remaining: 200, pct: 80, exceeded: false }],
    [999, { remaining: 1, pct: 100, exceeded: false }],
    [1000, { remaining: 0, pct: 100, exceeded: true }],
    [1001, { remaining: 0, pct: 100, exceeded: true }],
  ]
  for (const [used, expected] of cases) {
    test(`${used} kullanım`, () => {
      const s = summarizeOcrFairUse(used, 1000, NOV)
      expect(s).toMatchObject({ used, limit: 1000, ...expected })
      expect(s.renewsAt.toISOString()).toBe("2026-11-30T21:00:00.000Z")
    })
  }

  test("varsayılan sınır ticari sabittir", () => {
    expect(summarizeOcrFairUse(0).limit).toBe(ADDON_OCR_FAIR_USE_LIMIT)
    expect(ADDON_OCR_FAIR_USE_LIMIT).toBe(1000)
  })
})

describe("ocrFairUseNotice — tek seferlik eşik uyarısı", () => {
  test("yalnız 800, 900 ve 1000'de metin döner", () => {
    const hits: number[] = []
    for (let used = 1; used <= 1001; used++) {
      if (ocrFairUseNotice(used, 1000, 1, NOV) !== null) hits.push(used)
    }
    expect(hits).toEqual([800, 900, 1000])
  })

  test("%80 metni sayıları Türkçe binlik ayırıcıyla yazar", () => {
    expect(ocrFairUseNotice(800, 1000, 1, NOV)).toBe(
      "Ruhsat okuma: bu ay 1.000 taramanın 800 tanesini kullandınız. Kalan 200 tarama.",
    )
    expect(ocrFairUseNotice(900, 1000, 1, NOV)).toContain("Kalan 100 tarama.")
  })

  test("şube eki yalnız birden fazla şubede", () => {
    const suffix = "Hak hesap genelinde, tüm şubeler için ortaktır."
    expect(ocrFairUseNotice(800, 1000, 1, NOV)).not.toContain(suffix)
    expect(ocrFairUseNotice(800, 1000, 3, NOV)).toEndWith(` ${suffix}`)
  })

  test("son hak: yenilenme tarihi İstanbul ayının 1'i", () => {
    expect(ocrFairUseNotice(1000, 1000, 1, NOV)).toBe(
      "Bu ayki ruhsat okuma hakkınızın sonuncusunu kullandınız. Yeni okumalar 1 Aralık 2026 tarihinde açılır; o zamana kadar bilgileri elle girebilirsiniz.",
    )
  })

  test("kesirli eşik yukarı yuvarlanır", () => {
    expect(ocrFairUseNotice(Math.ceil(15 * 0.8), 15, 1, NOV)).not.toBeNull()
    expect(ocrFairUseNotice(11, 15, 1, NOV)).toBeNull()
  })
})

describe("decideOcrFairUse — sağlayıcı çağrısından önceki karar", () => {
  // `usedBefore` bu okumadan ÖNCEKİ sayım; `<` yerine `<=` yazılırsa 999 reddedilir.
  const cases: [number, boolean, number | null][] = [
    [799, true, 800],
    [899, true, 900],
    [998, true, null],
    [999, true, 1000],
    [1000, false, null],
    [1001, false, null],
  ]
  for (const [usedBefore, allowed, noticeAt] of cases) {
    test(`${usedBefore} önceki okuma → ${allowed ? "izin" : "ret"}`, () => {
      const decision = decideOcrFairUse(usedBefore, 1000, 1, NOV)
      expect(decision.allowed).toBe(allowed)
      expect(decision.notice).toBe(noticeAt === null ? null : ocrFairUseNotice(noticeAt, 1000, 1, NOV))
    })
  }

  test("son hak (999 → 1000) son-hak metnini verir", () => {
    expect(decideOcrFairUse(999, 1000, 1, NOV).notice).toStartWith("Bu ayki ruhsat okuma hakkınızın sonuncusunu")
  })

  test("şube sayısı uyarı metnine geçer", () => {
    expect(decideOcrFairUse(799, 1000, 2, NOV).notice).toEndWith("tüm şubeler için ortaktır.")
  })
})

test("uyarı eşiği kesin sayıdır: 799 değil 800", () => {
  expect(ocrFairUseWarningThreshold(1000)).toBe(800)
  // Yüzde 799'u %80'e yuvarlar; eşik kararı yüzdeden verilmemeli.
  expect(summarizeOcrFairUse(799, 1000, NOV).pct).toBe(80)
  expect(799 >= ocrFairUseWarningThreshold(1000)).toBe(false)
  expect(ocrFairUseWarningThreshold(15)).toBe(12)
})

test("ret metni sınırı ve yenilenme tarihini verir, elle girişi işaret eder", () => {
  const message = ocrFairUseExceededMessage(1000, ocrFairUseWindow(NOV).renewsAt)
  expect(message).toBe(
    "Bu ay ruhsat okuma hakkınız doldu (1.000 tarama). Bilgileri elle girerek devam edebilirsiniz; hak 1 Aralık 2026 tarihinde yenilenir. Ek hak için bizimle iletişime geçin.",
  )
  expect(OCR_FAIR_USE_EXCEEDED_CODE).toBe("ocr_fair_use_exceeded")
})

test("satış metni sınırı sabitten üretir (gösterim ve uygulama ayrışmasın)", () => {
  const ocr = ADDON_CATALOG.find((addon) => addon.key === "ocrIntake")
  expect(ocr?.includedUsage).toBe("Adil kullanım: 1.000 tarama/ay")
})

// ——— Kaynak kapısı (#1051) ———

const SRC = join(import.meta.dir, "..", "..")
const API = join(SRC, "app", "api")

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (full.endsWith(".ts") && !full.endsWith(".test.ts")) out.push(full)
  }
  return out
}

/** `ocrLog.create(` çağrılarının argüman metni — parantez dengesiyle kapanışa kadar. */
function createBodies(source: string): string[] {
  const bodies: string[] = []
  const token = "ocrLog.create("
  let from = 0
  for (;;) {
    const at = source.indexOf(token, from)
    if (at === -1) return bodies
    let depth = 0
    let end = at + token.length - 1
    for (; end < source.length; end++) {
      if (source[end] === "(") depth++
      else if (source[end] === ")" && --depth === 0) break
    }
    bodies.push(source.slice(at, end + 1))
    from = at + 1
  }
}

test("API'deki her OcrLog yazımı okuma türünü (scanType) yazar", () => {
  let total = 0
  for (const file of walk(API)) {
    const source = readFileSync(file, "utf8")
    for (const body of createBodies(source)) {
      total++
      expect({ file: relative(SRC, file), hasScanType: body.includes("scanType:") }).toEqual({
        file: relative(SRC, file),
        hasScanType: true,
      })
    }
  }
  // 4 rota, 7 yazım: ruhsat (2), plaka (1), şase (2), parça kutusu (2).
  expect(total).toBeGreaterThanOrEqual(7)
})

test("cache hit yazımları cacheHit: true işaretler (sayımdan düşer)", () => {
  for (const rel of ["smart-capture/ocr/route.ts", "vin/scan/route.ts", "parts/ocr/route.ts"]) {
    const source = readFileSync(join(API, rel), "utf8")
    const cacheBody = createBodies(source).find((body) => body.includes("cachedLog.extractedJson"))
    expect({ rel, cacheHit: cacheBody?.includes("cacheHit: true") }).toEqual({ rel, cacheHit: true })
  }
})

test("ruhsat rotası sayımı yalnız cache yokken, normalize ve sağlayıcı çağrısından ÖNCE yapar", () => {
  const source = readFileSync(join(API, "smart-capture", "ocr", "route.ts"), "utf8")
  const cacheLookup = source.indexOf("const cachedLog =")
  const guard = source.indexOf("if (!cachedLog) {")
  const count = source.indexOf("countOcrFairUseScans(")
  const decide = source.indexOf("decideOcrFairUse(", count)
  const refuse = source.indexOf("OCR_FAIR_USE_EXCEEDED_CODE,", decide)
  const normalize = source.indexOf("normalizeRegistrationImage(")
  const cacheReturn = source.indexOf("if (cachedLog) {")
  const providerCall = source.indexOf("provider.extractRegistration(")
  expect(cacheLookup).toBeGreaterThan(-1)
  expect(guard).toBeGreaterThan(cacheLookup)
  expect(count).toBeGreaterThan(guard)
  expect(decide).toBeGreaterThan(count)
  expect(refuse).toBeGreaterThan(decide)
  // Reddedilen istek görsel işleme maliyeti doğurmaz.
  expect(normalize).toBeGreaterThan(refuse)
  expect(cacheReturn).toBeGreaterThan(normalize)
  expect(providerCall).toBeGreaterThan(cacheReturn)
  // Tek sayım: sağlayıcı çağrısından önce ikinci bir kapı yok.
  expect(source.indexOf("countOcrFairUseScans(", count + 1)).toBe(-1)
  expect(source).toContain("status: 429")
  expect(source).toContain("...(fairUseNotice ? { notice: fairUseNotice } : {})")
  // Kapsam yalnız oturum atölyesinden çözülür, istek gövdesinden değil.
  expect(source).toContain("resolveBillingAccount(workshop)")
})

const RUHSAT_SURFACES = [
  "components/intake/smart-capture-registration.tsx",
  "components/vehicles/ruhsattan-oku.tsx",
  "components/intake/registration-camera-scanner.tsx",
]

test("üç ruhsat yüzeyi eşik uyarısını tek yardımcıyla gösterir", () => {
  for (const rel of RUHSAT_SURFACES) {
    const source = readFileSync(join(SRC, rel), "utf8")
    expect({ rel, helper: source.includes("notifyOcrFairUse(data.notice)") }).toEqual({ rel, helper: true })
    expect({ rel, bareToast: source.includes("toast.warning(data.notice") }).toEqual({ rel, bareToast: false })
  }
})

test("ruhsat kamerası hak dolunca birincil eylemi el ile girişe çevirir; plaka/şase değişmez", () => {
  const registration = readFileSync(join(SRC, "components/intake/registration-camera-scanner.tsx"), "utf8")
  expect(registration).toContain("[OCR_FAIR_USE_EXCEEDED_CODE]")
  expect(registration).toContain("manualEntryErrorCodes={FAIR_USE_MANUAL_ENTRY_CODES}")
  for (const rel of ["components/intake/vin-scanner.tsx", "components/intake/plate-scanner.tsx"]) {
    const source = readFileSync(join(SRC, rel), "utf8")
    expect({ rel, optIn: source.includes("manualEntryErrorCodes") }).toEqual({ rel, optIn: false })
  }
})

test("faturalama paneli uyarıyı kesin eşikle verir, gösterilen sayımı sınırda tutar", () => {
  const panel = readFileSync(join(SRC, "components/billing/billing-usage-panel.tsx"), "utf8")
  expect(panel).toContain("ocr.used >= ocrFairUseWarningThreshold(ocr.limit)")
  expect(panel).not.toContain("ocr.pct >= 80")
  expect(panel).toContain("Math.min(ocr.used, ocr.limit)")
  // İstemci paneli Prisma'lı modülü içe aktarmaz.
  expect(panel).not.toContain('from "@/lib/ocr/fair-use"')
  const manager = readFileSync(join(SRC, "components/billing/billing-plan-manager.tsx"), "utf8")
  expect(manager).not.toContain('from "@/lib/ocr/fair-use"')
})
