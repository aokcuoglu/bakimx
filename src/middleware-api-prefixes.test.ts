import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * #1240 — `src/app/api/*` dizinleri ile middleware oturum kapısı senkron kalmalı.
 *
 * `/api/vin` ve `/api/plate` `PROTECTED_API_PREFIX`te yoktu: oturumsuz istek
 * middleware'de 401 almıyor, satış oturumu 403 kapısından geçiyordu. Yeni bir
 * iş yeri API dizini listeye eklenmezse bu test kırmızı kalır; bilinçli olarak
 * dışarıda bırakılan dizin gerekçesiyle EXCLUDED'a yazılır.
 *
 * Middleware'den export edilmez (middleware dosyası yalnız `middleware` ve
 * `config` dışa vermeli); liste kaynaktan ayrıştırılır.
 */

const SRC = join(import.meta.dir)
const middlewareSource = readFileSync(join(SRC, "middleware.ts"), "utf8")

function readList(name: string): string[] {
  const match = middlewareSource.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\n?\\]`))
  if (!match) throw new Error(`${name} middleware.ts içinde bulunamadı`)
  return [...match[1].matchAll(/"(\/api\/[^"]+)"/g)].map((m) => m[1])
}

/** Bilinçli olarak PROTECTED_API_PREFIX dışında: anahtar = dizin adı. */
const EXCLUDED: Record<string, string> = {
  admin: "platform konsolu; her route kendi içinde requireAdminCapability ile kapılı (satış yüzeyi /admin/sales burayı kullanır)",
  auth: "giriş/kayıt/çıkış akışları oturumsuz çalışır; PUBLIC_API_PREFIX içinde",
  checkout: "oturumsuz deneme/ödeme akışı; PUBLIC_API_PREFIX içinde",
  cron: "EventBridge çağırır, oturum yok; kendi gizli anahtarıyla doğrular; PUBLIC_API_PREFIX içinde",
  "demo-ocr": "landing sayfasındaki oturumsuz OCR demosu",
  "demo-request": "landing demo talep formu, oturumsuz; PUBLIC_API_PREFIX içinde",
  health: "yük dengeleyici/ECS sağlık sondası, oturumsuz",
  "live-chat": "ziyaretçi canlı sohbeti (landing) ve platform personeli; route'lar kendi kapısını uygular",
  payments: "TAMI 3D Secure geri çağrısı banka tarafından oturumsuz gelir; route'lar kendi doğrulamasını yapar",
  "support-request": "oturumsuz destek formu; PUBLIC_API_PREFIX içinde",
  version: "istemci sürüm bildirimi için herkese açık sürüm kimliği",
  webhooks: "GetirBakım sunucudan sunucuya çağrısı; imza/anahtar ile doğrulanır, oturum yok",
}

const apiDirs = readdirSync(join(SRC, "app/api"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

describe("middleware API oturum kapısı kapsamı (#1240)", () => {
  const protectedPrefixes = readList("PROTECTED_API_PREFIX")

  test("her api dizini korunan listede ya da gerekçeli EXCLUDED'da", () => {
    const unclassified = apiDirs.filter(
      (dir) => !protectedPrefixes.includes(`/api/${dir}`) && !(dir in EXCLUDED),
    )
    expect(unclassified).toEqual([])
  })

  test("EXCLUDED girdilerinin gerekçesi var ve dizin hâlâ mevcut", () => {
    for (const [dir, reason] of Object.entries(EXCLUDED)) {
      expect(reason.length).toBeGreaterThan(20)
      expect(apiDirs).toContain(dir)
    }
  })

  test("bir dizin hem korunan hem EXCLUDED olamaz", () => {
    const both = Object.keys(EXCLUDED).filter((dir) => protectedPrefixes.includes(`/api/${dir}`))
    expect(both).toEqual([])
  })

  test("vin ve plate korunuyor", () => {
    expect(protectedPrefixes).toContain("/api/vin")
    expect(protectedPrefixes).toContain("/api/plate")
  })
})
