import { describe, expect, test } from "bun:test"
import { join, relative } from "node:path"
import ts from "typescript"

import { eachTsx, utilityCore, utilityVariants } from "@/components/ui/jsx-source-scan"

// Hover yüzeyi kapısı (#1542). `--muted` sayfa zemini (`--background`) ile AYNI
// tondadır (#f5f7fb), yani `hover:bg-muted` yalnız beyaz bir yüzeyde (`bg-card`,
// popover) görünür. Üç kalıp sessizce "hover yok" ya da "hover yarım" üretiyordu:
//
//   (a) Dinlenme zemini `bg-background` ya da çıplak `bg-muted` olan öğede
//       `hover:bg-muted(/N)` — iki ton aynı, hover görünmez (rehber bağlantı kartları).
//   (b) `sticky` hücrede yarı saydam `group-hover:bg-<token>/N` — yatay kaydırmada
//       arkasından geçen satır içeriği hover sırasında hücrenin içinden görünür.
//       Opak karışım kullan: `group-hover:bg-[color-mix(in_oklab,var(--muted)_60%,var(--card))]`.
//   (c) Aynı varyant zincirinde iki `hover:bg-*` — CSS sırasına göre biri ölüdür
//       (`hover:bg-muted/60 hover:bg-muted/30`).
//
// Kural: docs/ui-control-sizing.md → "Hover yüzeyi".
//
// Kör noktalar (bilerek taranmıyor):
// - Yalnız `.tsx` taranır: `.ts` dosyalarındaki cva varyantları ve sınıf sabitleri görünmez.
// - Kurallar yalnız TEK bir dize literali içinde bakar: `cn("bg-background", "hover:bg-muted")`
//   gibi parçalara bölünmüş sınıflar, şablon dizesinin `${…}` ile ayrılmış parçaları,
//   değişkende/sabitte birleştirilen `className` görünmez.
// - Zemin ata öğeden geliyorsa (gri bölüm içinde `bg-transparent` satır + `hover:bg-muted`)
//   görünmez; bileşen sınırını aşamaz.
// - (a) yalnız varyantsız zemin + yalnız `hover:` önekli dolguyu eşler; `md:bg-muted md:hover:bg-muted`
//   ya da `dark:` zinciri taranmaz.
// - (b) `sticky` ile hover dolgusu aynı literalde olmalı; `group-hover/<ad>:` adlı gruplar dahil,
//   ama `hover:` (grup olmayan) yarı saydam dolgu sayılmaz.

const SRC = join(import.meta.dir, "..")

// `dosya: gerekçe` (≥20 karakter) — bilinçli istisna. Gerekçesiz ekleme yapma.
const ALLOWLIST: Record<string, string> = {}

type Rule = "a" | "b" | "c"
type Finding = { rule: Rule; line: number; literal: string }

// Renk olmayan `bg-*` yardımcıları (konum, boyut, gradyan, kırpma) çift-hover kuralına girmez.
const NON_COLOUR_BG = /^bg-(?:linear|radial|conic|gradient|clip|origin|blend|no-repeat|repeat|cover|contain|auto|center|top|bottom|left|right|fixed|local|scroll|none|size|position)(?:-|$)/
const MUTED_FILL = /^bg-muted(?:\/[\w.[\]]+)?$/
const TRANSLUCENT_TOKEN = /^bg-[a-z][\w-]*\/[\w.[\]]+$/

function tokens(literal: string): string[] {
  return literal.split(/\s+/).filter(Boolean)
}

function classifyLiteral(literal: string): Rule[] {
  const list = tokens(literal)
  const rules: Rule[] = []
  const parsed = list.map((token) => ({ core: utilityCore(token), variants: utilityVariants(token) }))

  const resting = parsed.some((t) => t.variants.length === 0 && (t.core === "bg-background" || t.core === "bg-muted"))
  const hoverMuted = parsed.some((t) => t.variants.length === 1 && t.variants[0] === "hover" && MUTED_FILL.test(t.core))
  if (resting && hoverMuted) rules.push("a")

  const sticky = parsed.some((t) => t.variants.length === 0 && t.core === "sticky")
  const translucentGroupHover = parsed.some(
    (t) => t.variants.some((v) => v === "group-hover" || v.startsWith("group-hover/")) && TRANSLUCENT_TOKEN.test(t.core),
  )
  if (sticky && translucentGroupHover) rules.push("b")

  const seen = new Set<string>()
  for (const t of parsed) {
    if (!t.variants.includes("hover") || !t.core.startsWith("bg-") || NON_COLOUR_BG.test(t.core)) continue
    const chain = t.variants.join(":")
    if (seen.has(chain)) {
      rules.push("c")
      break
    }
    seen.add(chain)
  }
  return rules
}

function findHoverSurfaceIssues(source: string, fileName = "scan.tsx"): Finding[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const findings: Finding[] = []
  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      // Yorumlar AST'de düğüm değildir; yalnız gerçek dize literalleri taranır.
      for (const rule of classifyLiteral(node.text)) {
        const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
        findings.push({ rule, line, literal: node.text })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return findings
}

describe("hover yüzeyi kapısı — fikstürler", () => {
  test("(a) gri zeminde gri hover kırmızı, beyaz kartta yeşil", () => {
    expect(classifyLiteral("rounded-xl border bg-background p-5 hover:bg-muted/60")).toEqual(["a"])
    expect(classifyLiteral("bg-muted hover:bg-muted")).toEqual(["a"])
    expect(classifyLiteral("rounded-xl border bg-card p-5 hover:bg-muted/60")).toEqual([])
    expect(classifyLiteral("bg-background hover:bg-secondary")).toEqual([])
    expect(classifyLiteral("bg-muted/50 hover:bg-primary/5")).toEqual([])
  })

  test("(b) sticky hücrede yarı saydam grup hover'ı kırmızı, opak karışım yeşil", () => {
    expect(classifyLiteral("px-4 py-3 sticky right-0 bg-card group-hover:bg-muted/60")).toEqual(["b"])
    expect(classifyLiteral("sticky right-0 bg-card group-hover/row:bg-muted/50")).toEqual(["b"])
    expect(
      classifyLiteral("px-4 py-3 sticky right-0 bg-card group-hover:bg-[color-mix(in_oklab,var(--muted)_60%,var(--card))]"),
    ).toEqual([])
    expect(classifyLiteral("px-4 py-3 bg-card group-hover:bg-muted/60")).toEqual([])
  })

  test("(c) aynı zincirde iki hover dolgusu kırmızı, farklı zincir yeşil", () => {
    expect(classifyLiteral("bg-card hover:bg-muted/60 hover:bg-muted/30")).toEqual(["c"])
    expect(classifyLiteral("bg-muted/50 hover:bg-muted/60 hover:bg-primary/5")).toEqual(["c"])
    expect(classifyLiteral("hover:bg-muted dark:hover:bg-input/50")).toEqual([])
    expect(classifyLiteral("hover:bg-muted hover:bg-no-repeat")).toEqual([])
  })

  test("yorumdaki örnek taranmaz, şablon parçası taranır", () => {
    const source = [
      "// <div className=\"bg-background hover:bg-muted\" />",
      "const a = <div className=\"bg-card hover:bg-muted\" />",
      "const b = `sticky bg-card group-hover:bg-muted/60 ${x}`",
    ].join("\n")
    const found = findHoverSurfaceIssues(source)
    expect(found.map((f) => [f.rule, f.line])).toEqual([["b", 3]])
  })
})

test("src/**/*.tsx hover yüzeyi kurallarına uyar", () => {
  const offenders: string[] = []
  eachTsx(SRC, (path, source) => {
    const rel = relative(SRC, path)
    if (ALLOWLIST[rel]) return
    for (const f of findHoverSurfaceIssues(source, path)) {
      offenders.push(`${rel}:${f.line} (${f.rule}) ${f.literal.slice(0, 120)}`)
    }
  })
  expect(offenders).toEqual([])
})

test("ALLOWLIST gerekçeli ve bayat değil", async () => {
  for (const [file, reason] of Object.entries(ALLOWLIST)) {
    expect(reason.length).toBeGreaterThanOrEqual(20)
    // İhlali kalmayan dosya listede durmaz: istisna ancak hâlâ bir bulgu üretiyorsa geçerlidir.
    const source = await Bun.file(join(SRC, file)).text()
    expect(findHoverSurfaceIssues(source, file).length).toBeGreaterThanOrEqual(1)
  }
})
