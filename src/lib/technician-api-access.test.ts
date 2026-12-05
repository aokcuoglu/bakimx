import { describe, expect, test } from "bun:test"
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import {
  TECHNICIAN_ALLOWED_API_PREFIXES,
  isApiRouteAllowedForTechnician,
} from "@/lib/technician-route-access"

/**
 * #1497 — `/api` teknisyen kapısı deny-by-default: her `src/app/api/*` üst dizini ya
 * `TECHNICIAN_ALLOWED_API_PREFIXES`te ya da gerekçeli OFFICE_ONLY'de olmak zorunda.
 * Yeni dizin eklenip sınıflanmazsa test kırmızıya düşer; sınıflanmamış dizin
 * çalışma zamanında zaten teknisyene kapalıdır (varsayılan-ret).
 *
 * Kör nokta: yalnız üst dizin düzeyini görür; izinli bir dizinin altındaki ofis
 * ucu (ör. `/api/orders/<ofis-ucu>`) o dizinin kendi yetki kapısına güvenir.
 */

/** Teknisyene bilerek KAPALI: anahtar = dizin adı. */
const OFFICE_ONLY: Record<string, string> = {
  billing: "abonelik, fatura ve makbuz verisi; yalnız yönetici/sahip rolleri görür",
  branches: "şube listesi ve yönetimi ofis işidir; yalnız /api/branches/switch teknisyene açık",
  cashbox: "ciro, alacak ve tahsilat verisi; teknisyen rolleri cashbox.manage taşımaz",
  communications: "iletişim şablonları ve test gönderimi; ofis ayarı",
  onboarding: "atölye kurulum sihirbazı; yönetici işi",
  settings: "atölye ayarları (marka, çalışma saatleri, şablonlar); kişisel ayar /api/account altında",
  workshop: "atölye profili ve ayarları; yönetici işi",
}

/**
 * `requireIdentity` kapısına ulaşmayan route'lar: dizin izinli listede olmasa da kapı
 * burada uygulanmaz. Anahtar = repo köküne göre route dosyası.
 */
const GATE_BYPASS: Record<string, string> = {
  "src/app/api/billing/orders/[id]/receipt/route.ts":
    "getSession ile kimlik doğrular, requireIdentity'ye ulaşmaz; rol kontrolü ayrı takip konusu",
}

const apiDirs = readdirSync(join(import.meta.dir, "../app/api"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

const allowedDirs = new Set(
  TECHNICIAN_ALLOWED_API_PREFIXES.map((prefix) => prefix.split("/")[2]),
)

describe("teknisyen /api kapısı kapsamı (#1497)", () => {
  test("her api dizini izinli listede ya da gerekçeli OFFICE_ONLY'de", () => {
    const unclassified = apiDirs.filter((dir) => !allowedDirs.has(dir) && !(dir in OFFICE_ONLY))
    expect(unclassified).toEqual([])
  })

  test("OFFICE_ONLY girdisi gerekçeli, dizin mevcut ve izinli listede değil (branches/switch hariç)", () => {
    for (const [dir, reason] of Object.entries(OFFICE_ONLY)) {
      expect(reason.length).toBeGreaterThan(20)
      expect(apiDirs).toContain(dir)
      if (dir !== "branches") expect(allowedDirs.has(dir)).toBe(false)
    }
    expect(TECHNICIAN_ALLOWED_API_PREFIXES.filter((p) => p.startsWith("/api/branches"))).toEqual([
      "/api/branches/switch",
    ])
  })

  test("GATE_BYPASS girdisi gerekçeli ve dosya mevcut (bayat girdi yok)", () => {
    for (const [file, reason] of Object.entries(GATE_BYPASS)) {
      expect(reason.length).toBeGreaterThanOrEqual(20)
      expect(existsSync(join(import.meta.dir, "../..", file))).toBe(true)
    }
  })

  test("izinli ön eklerin dizini mevcut (bayat girdi yok)", () => {
    for (const dir of allowedDirs) expect(apiDirs).toContain(dir)
  })

  test("sınıflanmamış gelecek dizin teknisyene kapalı", () => {
    expect(isApiRouteAllowedForTechnician("/api/yeni-ofis-ucu")).toBe(false)
    expect(isApiRouteAllowedForTechnician("/api/cashbox/export")).toBe(false)
    expect(isApiRouteAllowedForTechnician("/api/technician/push")).toBe(true)
  })
})
