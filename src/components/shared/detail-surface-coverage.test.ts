import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * #1366 — detay sayfaları tek yüzeyi paylaşır: `@/components/shared/detail-surface`
 * (`DetailPanel`, `DetailField`, `DetailItem`, `DetailPanelLink`…). Bu kapı
 * kaynağı tarar ve taşınmış bir detay sayfasında eski kalıbın geri gelmesini
 * engeller:
 *   - dosya-yerel satır/kart yardımcısı (`function SectionCard`, `InfoRow`,
 *     `DefinitionRow`, `DetailRow`…) — her sayfa kendi etiket/değer satırını
 *     yeniden yazıyordu, ölçüler sayfadan sayfaya kayıyordu;
 *   - 12px altı keyfi yazı (`text-[10px]`, `text-[11px]`);
 *   - BÜYÜK HARF etiket (`uppercase tracking-wider`);
 *   - aynı dizede `text-primary` + `hover:text-primary` (hover'da hiç değişmeyen,
 *     gri zeminde AA'yı geçmeyen bağlantı) — panel bağlantısı `DetailPanelLink`;
 *   - `@/components/ui/card` (çerçeveli kart kabuğu) — panel kartı `DetailPanel`.
 *
 * `PENDING` henüz taşınmamış sayfalar ve onları taşıyacak issue. Liste yalnız
 * küçülür: ihlali kalmamış bir sayfa listede durursa test düşer — listeden çıkar.
 *
 * Kör noktalar (kaynak metin taraması):
 *   - listede olmayan adla yazılmış yerel yardımcı (`function Field`, `const Line`)
 *     ya da başka dosyaya taşınmış bir satır bileşeni;
 *   - `cn("text-primary", "hover:text-primary")` gibi iki ayrı dizeye bölünmüş
 *     bağlantı sınıfları (çift yalnız aynı dize literalinde aranır);
 *   - değişkene / sabite saklanan `className` ve `text-(length:--x)` gibi
 *     değişkenli yazı boyutu; `em` birimli keyfi boyut;
 *   - yeniden dışa aktaran ara modül üzerinden gelen `Card`.
 */
const SRC = join(import.meta.dir, "..", "..")

const DETAIL_FILES = [
  "components/customers/customer-detail.tsx",
  "app/(app)/cashbox/payments/[id]/page.tsx",
  "components/vehicles/vehicle-detail.tsx",
  "components/vehicles/vehicle-passport.tsx",
  "components/quotes/quote-detail.tsx",
  "components/appointments/appointment-detail.tsx",
  "components/reminders/reminder-detail.tsx",
  "components/parts/part-detail.tsx",
  "components/suppliers/supplier-detail.tsx",
] as const

/** Taşınmayı bekleyen dosya → issue numarası. */
const PENDING: Partial<Record<(typeof DETAIL_FILES)[number], number>> = {
  "components/vehicles/vehicle-detail.tsx": 1394,
  "components/vehicles/vehicle-passport.tsx": 1394,
  "components/quotes/quote-detail.tsx": 1395,
  "components/appointments/appointment-detail.tsx": 1395,
  "components/reminders/reminder-detail.tsx": 1395,
  "components/parts/part-detail.tsx": 1396,
  "components/suppliers/supplier-detail.tsx": 1396,
}

const LOCAL_HELPER =
  /\b(function|const|let)\s+(SectionCard|InfoItem|InfoRow|SummaryItem|SummaryRow|DefinitionRow|DetailRow|DetailItem|CompactDetail|QuickStat|PriceRow)\b/g
/** 12px altı: `text-[11px]`, `text-[10.5px]` ve rem karşılıkları (`text-[0.625rem]`, `text-[0.6875rem]`; 0.75rem = 12px). */
const TINY_TEXT = /\btext-\[(?:(?:\d|1[01])(?:\.\d+)?px|0?\.(?:[0-6]\d*|7(?:[0-4]\d*)?)rem)\]/g
const CARD_IMPORT = /from\s+["']@\/components\/ui\/card["']/
const UPPERCASE_LABEL = /uppercase tracking-wider/g
const STRING_LITERAL = /"[^"\n]*"|'[^'\n]*'|`[^`]*`/g

function detailSurfaceViolations(source: string): string[] {
  const found: string[] = []
  for (const m of source.matchAll(LOCAL_HELPER)) found.push(`yerel yardımcı: ${m[1]} ${m[2]}`)
  for (const m of source.matchAll(TINY_TEXT)) found.push(`12px altı yazı: ${m[0]}`)
  for (const m of source.matchAll(UPPERCASE_LABEL)) found.push(`BÜYÜK HARF etiket: ${m[0]}`)
  for (const m of source.matchAll(STRING_LITERAL)) {
    const classes = m[0].slice(1, -1).split(/\s+/)
    if (classes.includes("text-primary") && classes.includes("hover:text-primary")) {
      found.push("text-primary + hover:text-primary bağlantı → DetailPanelLink")
    }
  }
  if (CARD_IMPORT.test(source)) found.push("@/components/ui/card içe aktarımı → DetailPanel")
  return found
}

describe("detay sayfası yüzeyi (#1366)", () => {
  test("tarayıcı kalıpları yakalar", () => {
    expect(detailSurfaceViolations("function InfoRow() {}")).toHaveLength(1)
    expect(detailSurfaceViolations("const InfoRow = () => null")).toHaveLength(1)
    expect(detailSurfaceViolations("const InfoRowLabel = 1")).toHaveLength(0)
    expect(detailSurfaceViolations('<p className="text-[11px]">')).toHaveLength(1)
    expect(detailSurfaceViolations('<p className="text-[12px]">')).toHaveLength(0)
    expect(detailSurfaceViolations('<p className="text-[0.625rem]">')).toHaveLength(1)
    expect(detailSurfaceViolations('<p className="text-[0.6875rem]">')).toHaveLength(1)
    expect(detailSurfaceViolations('<p className="text-[0.7rem]">')).toHaveLength(1)
    expect(detailSurfaceViolations('<p className="text-[0.75rem]">')).toHaveLength(0)
    expect(detailSurfaceViolations('<p className="text-[0.8125rem]">')).toHaveLength(0)
    expect(detailSurfaceViolations("import { Card } from '@/components/ui/card'")).toHaveLength(1)
    expect(detailSurfaceViolations('<p className="text-xs uppercase tracking-wider">')).toHaveLength(1)
    expect(detailSurfaceViolations('<a className="text-primary hover:text-primary">')).toHaveLength(1)
    expect(detailSurfaceViolations('<a className="text-primary-strong hover:underline">')).toHaveLength(0)
    expect(detailSurfaceViolations('import { Card } from "@/components/ui/card"')).toHaveLength(1)
  })

  test("taşınmış detay sayfaları eski kalıbı taşımaz", () => {
    const offenders: string[] = []
    for (const file of DETAIL_FILES) {
      if (PENDING[file]) continue
      const found = detailSurfaceViolations(readFileSync(join(SRC, file), "utf8"))
      if (found.length > 0) offenders.push(`${file}: ${found.join("; ")}`)
    }
    expect(offenders).toEqual([])
  })

  test("PENDING listesi yalnız küçülür: ihlali kalmayan sayfa listeden çıkar", () => {
    const stale: string[] = []
    for (const [file, issue] of Object.entries(PENDING)) {
      expect(DETAIL_FILES as readonly string[]).toContain(file)
      const found = detailSurfaceViolations(readFileSync(join(SRC, file), "utf8"))
      if (found.length === 0) stale.push(`${file} (#${issue})`)
    }
    expect(stale).toEqual([])
  })
})
