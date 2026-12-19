import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { relative, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { cn } from "@/lib/utils"
import { eachTsx, jsxOpeningTags } from "./jsx-source-scan"
import { buttonVariants } from "./button"
import { tabsListVariants } from "./tabs"

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8")

/**
 * Kontrol ölçüsü (docs/ui-control-sizing.md; e-santral 22-11, GetirBakım 19-12):
 * telefonda iOS dokunma ölçüsü (44px), md+ masaüstü veri ekranlarında kompakt
 * (36px). Breakpoint yalnız md'dir; çağrı yerinde boyut ezilmez. Köşe GetirBakım
 * yönetim paneliyle aynı: düğme 12px, gölgesiz (#1530).
 */

/** `size: {` bloğunun gövdesini kaba ama yeterli bir şekilde çıkarır. */
function buttonSizeBlock() {
  const source = read("./button.tsx")
  const start = source.indexOf("      size: {")
  const end = source.indexOf("      },\n    },\n    defaultVariants:")
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  return source.slice(start, end)
}

describe("kontrol ölçeği — e-santral (mobil 44px / masaüstü 36px)", () => {
  const globals = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8")

  test("--control-* değişkenleri telefonda 44px, md+ 36px", () => {
    const [mobile, desktop] = globals.split("@media (min-width: 768px)")
    expect(mobile).toContain("--control-h: 2.75rem;")
    expect(mobile).toContain("--control-fs: 17px;")
    expect(desktop).toContain("--control-h: 2.25rem;")
    expect(desktop).toContain("--control-fs: 15px;")
  })

  test("Button ölçüsünü değişkenden alır, md: sınıfı kullanmaz", () => {
    const block = buttonSizeBlock()
    expect(block).toContain('default: "h-(--control-h) gap-1.5 px-(--control-px)"')
    expect(block).toContain('sm: "h-(--control-h-sm) ')
    expect(block).toContain('lg: "h-(--control-h-lg) ')
    expect(block).toContain('xl: "h-(--control-h-xl) ')
    expect(block).toContain('xs: "h-(--control-h-xs) ')
    expect(block).toContain('compact: "h-(--control-h-xs) ')
    // Köşe tabandan (12px, #1530): kare ikon düğmesi hap değil.
    expect(block).toContain('icon: "size-(--control-h)"')
    expect(block).toContain('"icon-sm": "size-(--control-h-sm)"')
    expect(block).toContain('"icon-lg": "size-(--control-h-lg)"')
    expect(block).toContain('"icon-xs": "size-(--control-h-xs) rounded-md ')
    expect(block).toContain('"icon-compact": "size-(--control-h-xs) rounded-md"')
    // Kırılımlı boyut sınıfı çağrı yerindeki h-auto / px- düzeltmesini ezer.
    expect(read("./button.tsx")).not.toMatch(/(?:sm|md|lg|xl):(?:h|size|min-h|px|pl|pr|text|rounded)-/)
    expect(block).not.toContain("has-data-[icon=")
  })

  /**
   * #889 — düğme olmayan kalıplar çağrı yerinde `h-auto` / `p-0` / `rounded-*`
   * yazmasın diye kendi `size`'ları var; alan görünümlü tetikleyici `field`
   * variant'ıyla girdinin köşesini taşır.
   */
  test("satır içi, liste satırı ve karo için size; alan görünümlü tetikleyici (#889)", () => {
    const block = buttonSizeBlock()
    expect(block).toContain('inline: "gap-1 rounded-sm p-0 text-[length:inherit] leading-[inherit]"')
    expect(block).toContain('row: "min-h-(--control-h) justify-start gap-3 rounded-md px-3 py-2.5 text-left ')
    expect(block).toContain('tile: "flex-col gap-1.5 overflow-hidden rounded-md p-0 ')
    expect(block).toContain('kiosk: "min-h-24 flex-col justify-center gap-2 rounded-lg px-2 py-3 ')
    expect(block).toContain('dock: "min-h-(--control-h) flex-col justify-center gap-0.5 rounded-md px-1 py-1 ')
    const button = read("./button.tsx")
    expect(button).toContain("border border-input bg-card font-normal text-foreground focus-visible:ring-4 focus-visible:ring-ring/20 aria-invalid:ring-4 aria-invalid:ring-destructive/10")
    expect(button).toContain('{ variant: "field", className: "rounded-(--control-radius)" }')
    // compact alan tetikleyicisi compact girdiyle aynı metin (telefonda 16px).
    expect(button).toContain('{ variant: "field", size: "compact", className: "text-(length:--control-fs-field-xs)" }')
    // row satırları variant'tan bağımsız aynı çerçeve kutusunda; hayalet satır soluk değil.
    expect(button).toContain('{ size: "row", variant: [...NO_BORDER_VARIANTS], className: "border border-transparent" }')
    expect(button).toContain('{ size: "row", variant: "ghost", className: "text-foreground dark:text-foreground" }')
    // Vitrin her boyutu gösterir.
    const page = read("../../app/design/page.tsx")
    expect(page).toContain('data-testid="button-sizes"')
    for (const size of ["inline", "row", "tile", "kiosk", "dock"]) expect(page).toContain(`size="${size}"`)
  })

  /**
   * #925 — ton variant'tan gelir (çağrı yeri kapısı control-call-sites.test.ts);
   * grup içi düğme grubun ölçüsünü izler; tarih seçici tetikleyicisi alan
   * görünümündedir.
   */
  test("ton variant'ları, grup içi düğme ölçüsü ve tarih seçici tetikleyicisi (#925)", () => {
    const button = read("./button.tsx")
    for (const key of ['"destructive-outline":', "tint:", '"on-photo":', '"on-photo-ghost":']) {
      expect(button).toContain(`        ${key}`)
    }
    // Kenarlıksız ton variant'ları row satırında şeffaf 1px çerçeve alır.
    const noBorder = button.slice(button.indexOf("const NO_BORDER_VARIANTS"), button.indexOf("] as const"))
    expect(noBorder).toContain('"tint",')
    expect(noBorder).toContain('"on-photo-ghost",')

    const group = read("./input-group.tsx")
    const start = group.indexOf("const inputGroupButtonVariants = cva(")
    expect(start).toBeGreaterThan(-1)
    const block = group.slice(start, group.indexOf("\n)\n", start))
    expect(block).toContain("h-[calc(var(--control-h)-4px)]")
    expect(block).toContain("size-[calc(var(--control-h)-4px)]")
    expect(block).not.toMatch(/\b(?:h|size)-[678]\b/)
    expect(group).not.toContain("inputGroupButtonFit")

    for (const file of ["./date-picker.tsx", "./date-range-picker.tsx", "./date-time-picker.tsx"]) {
      const source = read(file)
      expect(source).toContain('variant="field"')
      expect(source).not.toContain("font-normal")
    }

    const page = read("../../app/design/page.tsx")
    for (const variant of ["destructive-outline", "tint"]) expect(page).toContain(`["${variant}", `)
    for (const variant of ["on-photo", "on-photo-ghost"]) expect(page).toContain(`variant="${variant}"`)
  })

  /**
   * #928 — dilim 2 ton variant'ları: satır içi yıkıcı (`destructive-ghost`),
   * uyarı tonu (`warning-tint`), galeri oku (`on-photo-scrim`).
   */
  test("soluk-dinlenme deyimi: className text-muted-foreground variant'ın dinlenme kırmızısını düşürür, hover kalır (#928)", () => {
    const classes = cn(buttonVariants({ variant: "destructive-ghost", className: "text-muted-foreground" }))
    const tokens = classes.split(/\s+/)
    expect(tokens).not.toContain("text-destructive-strong")
    expect(tokens).toContain("text-muted-foreground")
    expect(tokens).toContain("hover:text-destructive-strong")
    expect(tokens).toContain("hover:bg-destructive/10")
  })

  test("dilim 2 ton variant'ları tanımlı, çerçevesiz olanlar NO_BORDER'da, koyu hover /20 yok (#928)", () => {
    const button = read("./button.tsx")
    for (const key of ['"destructive-ghost":', '"warning-tint":', '"on-photo-scrim":']) {
      expect(button).toContain(`        ${key}`)
    }
    const noBorder = button.slice(button.indexOf("const NO_BORDER_VARIANTS"), button.indexOf("] as const"))
    expect(noBorder).toContain('"destructive-ghost",')
    expect(noBorder).toContain('"on-photo-scrim",')
    // warning-tint kendi kenarlığını taşır: NO_BORDER'da olmamalı.
    expect(noBorder).not.toContain('"warning-tint"')
    // -strong metin bg-muted üstünde koyu hover /20'de AA'nın altına iner.
    const ghost = button.slice(button.indexOf('"destructive-ghost":'), button.indexOf('"warning-tint":'))
    expect(ghost).not.toContain("dark:hover:bg-destructive/20")

    const page = read("../../app/design/page.tsx")
    for (const variant of ["destructive-ghost", "warning-tint"]) expect(page).toContain(`["${variant}", `)
    expect(page).toContain('variant="on-photo-scrim"')
  })

  /** #1003 — dilim 3: renkli hayalet variant'lar ve yıkıcı hover kontrastı. */
  test("dilim 3: tint-ghost / success-ghost tanımlı ve çerçevesiz, yıkıcı hover kontrastı korunur (#1003)", () => {
    const button = read("./button.tsx")
    for (const key of ['"tint-ghost":', '"success-ghost":']) expect(button).toContain(`        ${key}`)
    const noBorder = button.slice(button.indexOf("const NO_BORDER_VARIANTS"), button.indexOf("] as const"))
    expect(noBorder).toContain('"tint-ghost",')
    expect(noBorder).toContain('"success-ghost",')
    // Ölçüm: -strong metin yıkıcı hover zemininde kart / sayfa / bg-muted üstünde
    // açıkta /14'ü, koyuda /10'u aşan dolguyla 4.5:1'in altına iner.
    for (const key of ['        destructive:\n', '"destructive-outline":']) {
      const start = button.indexOf(key)
      const body = button.slice(start, button.indexOf("\n", button.indexOf('",', start)))
      expect(body).not.toMatch(/hover:bg-destructive\/(?:2|3)\d/)
      expect(body).not.toMatch(/dark:(?:hover:)?bg-destructive\/(?:1[1-9]|[2-9]\d)/)
    }
    const page = read("../../app/design/page.tsx")
    for (const variant of ["tint-ghost", "success-ghost"]) expect(page).toContain(`["${variant}", `)
  })

  test("Input, Select, Textarea ve InputGroup değişkenden ölçülür", () => {
    for (const file of ["./input.tsx", "./select.tsx", "./textarea.tsx", "./input-group.tsx"]) {
      expect(read(file)).not.toMatch(/(?:sm|md|lg|xl):(?:h|min-h|px|pl|pr|text|rounded)-/)
    }
    expect(read("./input.tsx")).toContain('"h-(--control-h) w-full min-w-0')
    const select = read("./select.tsx")
    expect(select).toContain('size?: "sm" | "default" | "compact"')
    expect(select).toContain("data-[size=default]:h-(--control-h)")
    expect(select).toContain("data-[size=sm]:h-(--control-h-sm)")
    expect(select).toContain("data-[size=compact]:h-(--control-h-xs)")
    expect(read("./input-group.tsx")).toContain("relative flex h-(--control-h) w-full min-w-0")
  })

  test("Input / InputGroup size varyantı değişkenleri yeniden bağlar (#888)", () => {
    const input = read("./input.tsx")
    expect(input).toContain('type InputSize = "default" | "sm" | "compact" | "lg"')
    expect(input).toContain('Omit<React.ComponentProps<"input">, "size">')
    expect(input).toContain("data-size={size}")
    expect(input).toContain("data-[size=sm]:[--control-h:var(--control-h-sm)]")
    expect(input).toContain("data-[size=compact]:[--control-h:var(--control-h-xs)]")
    expect(input).toContain("data-[size=compact]:[--control-fs:var(--control-fs-field-xs)]")
    expect(input).toContain("data-[size=lg]:[--control-h:var(--control-h-lg)]")
    const group = read("./input-group.tsx")
    expect(group).toContain("data-size={size}")
    expect(group).toContain("inputSizeClasses,")
    // InputGroupInput ölçüyü gruptan miras alır; kendi size'ı yok.
    expect(group).toContain('}: Omit<React.ComponentProps<"input">, "size">) {')
    expect(read("./combobox.tsx")).toContain("<InputGroup size={size}")
  })

  test("compact metin girdisi telefonda 16px altına inmez (iOS odak yakınlaştırması)", () => {
    const [mobile, desktop] = globals.split("@media (min-width: 768px)")
    const px = (block: string) => Number(block.match(/--control-fs-field-xs: (\d+)px;/)?.[1])
    expect(px(mobile)).toBeGreaterThanOrEqual(16)
    expect(px(desktop)).toBe(14)
  })

  test("kalem düzenleyicisi kontrol ölçeğini yerelde ezmez", () => {
    const partsLaborGrid = read("../orders/parts-labor-grid.tsx")

    expect(partsLaborGrid).not.toContain("h-9")
  })
})

describe("dokunma ölçülü seçiciler — size=\"control\" (#846)", () => {
  test("Toggle ve Tabs primitive'leri ölçüyü değişkenden alır", () => {
    const toggle = read("./toggle.tsx")
    const tabs = read("./tabs.tsx")
    expect(toggle).toContain('control: "h-(--control-h) min-w-(--control-h)')
    // #889: seçenek kartı boyutu; outline seçili = birincil ton, segment = ray + beyaz kart.
    expect(toggle).toContain('row: "min-h-(--control-h) justify-start gap-3 rounded-md px-3 py-2.5 text-left ')
    expect(toggle).toContain("data-[state=on]:border-primary data-[state=on]:bg-primary/10 data-[state=on]:text-primary-strong")
    expect(toggle).toContain("data-[state=on]:bg-card data-[state=on]:text-foreground")
    expect(read("./toggle-group.tsx")).toContain("data-[variant=segment]:bg-muted data-[variant=segment]:p-0.5")
    expect(tabs).toContain("group-data-[size=control]/tabs-list:h-(--control-h)")
    // #854: segment sekmenin seçili tetikleyicisi Toggle segment gibi gri rayda beyaz kart.
    expect(tabs).toContain("data-[state=active]:bg-card data-[state=active]:text-foreground")
    expect(tabs).not.toContain("data-[state=active]:bg-background")
    for (const source of [toggle, tabs]) {
      expect(source).not.toMatch(/(?:sm|md|lg|xl):(?:h|size|min-h)-/)
    }
  })

  /**
   * Çağrı yeri mandalı: açılış etiketinde `h-7!` / `!h-7` / `md:h-7!` /
   * `size-7!` (ve `min-h`) yasak. Etiket TypeScript ayrıştırıcısıyla sınırlanır
   * (ok fonksiyonlu prop'lar ve `[&>svg]` etiketi bölmez).
   * Sınırı: sabite çıkarılmış sınıfları (`const cls = "h-7!"`) görmez.
   */
  const TOGGLE_TABS = ["ToggleGroupItem", "ToggleGroup", "Toggle", "TabsList", "TabsTrigger"]
  const IMPORTANT = /(?:^|[\s"'`:])(?:h|min-h|size)-[^\s"'`]+!|!(?:h|min-h|size)-[^\s"'`]+/

  /** Açılış etiketlerinin metni (ortak ayrıştırıcı: jsx-source-scan.ts). */
  const openingTags = (source: string) => jsxOpeningTags(source, TOGGLE_TABS).map((tag) => tag.text)

  const srcRoot = fileURLToPath(new URL("../../", import.meta.url))

  test("mandal regex'i bilinen ihlalleri yakalar", () => {
    const bad = [
      '<ToggleGroupItem onClick={() => go()} className="h-7!">',
      '<TabsTrigger className="md:h-7!">',
      '<ToggleGroupItem className="size-7! [&>svg]:size-4">',
      '<ToggleGroupItem className="[&>svg]:size-4 !h-7">',
    ]
    for (const tag of bad) {
      const found = openingTags(tag)
      expect(found.length).toBe(1)
      expect(IMPORTANT.test(found[0])).toBe(true)
    }
    expect(IMPORTANT.test(openingTags('<TabsList size="control" className="grid h-auto">')[0])).toBe(false)
  })

  test("ToggleGroup / Toggle / Tabs çağrı yerinde yükseklik `!` ile ezilmez", () => {
    const offenders: string[] = []
    eachTsx(srcRoot, (path, source) => {
      for (const tag of openingTags(source)) {
        if (IMPORTANT.test(tag)) offenders.push(`${path}: ${tag.slice(0, 80)}`)
      }
    })
    expect(offenders).toEqual([])
  })

  test('`line` sekme `size="control"` ile kontrol ölçüsüne bağlanır (#854)', () => {
    const tabs = read("./tabs.tsx")
    const lineControl = "group-data-[variant=line]/tabs-list:group-data-[size=control]/tabs-list:"
    // Tetikleyici: 44 / 36px, kontrol metni, seçili sekme mürekkep metin + 2px mürekkep çizgi.
    // Sahip kararı 19-12 (#1542): GetirBakım paneliyle birebir; e-santral'in mavi
    // seçili sekmesi (#854) tersine çevrildi.
    for (const cls of [
      "h-(--control-h)",
      "px-3",
      "text-(length:--control-fs)",
      "data-[state=active]:bg-transparent",
      "data-[state=active]:text-foreground",
      "after:bg-foreground",
      // Çizgi tetikleyicinin şeffaf kenarlığına oturur: şeridin border-b'siyle arada boşluk yok.
      "group-data-horizontal/tabs:after:-bottom-px",
      "group-data-horizontal/tabs:after:h-0.5",
      "group-data-vertical/tabs:after:-right-px",
      "group-data-vertical/tabs:after:w-0.5",
    ]) {
      expect(tabs).toContain(`${lineControl}${cls}`)
    }
    expect(tabs).not.toContain(`${lineControl}data-[state=active]:text-primary-strong`)
    expect(tabs).not.toContain(`${lineControl}after:bg-primary`)
    // Şerit: line'ın sabit 44px bandı yerine h-auto (yükseklik tetikleyiciden).
    const list = cn(tabsListVariants({ variant: "line", size: "control" }))
    expect(list).toContain("group-data-horizontal/tabs:h-auto")
    expect(list).not.toContain("group-data-horizontal/tabs:h-11")
    // Varsayılan line (28px) masaüstü yoğun yüzey için korunur.
    expect(tabs).toContain("group-data-[variant=line]/tabs-list:h-7")
    // Vitrin dokunma ölçülü sekme ve seçicileri gösterir.
    const page = read("../../app/design/page.tsx")
    expect(page).toContain('data-testid="selector-sizes"')
    expect(page).toContain('<TabsList variant="line" size="control"')
  })

  /**
   * #854 — telefonda dokunulan seçici dokunma ölçüsünü taşır: `TabsList`
   * `size="control"`, `ToggleGroup` ve tek başına `Toggle` `size="control"`
   * (seçenek kartı `row`; grup ölçüsü öğelere bağlamdan geçer). Upstream
   * varsayılanı (line sekme 28px, Toggle 32px) yalnız masaüstü yoğun yüzeyde
   * kalır ve aşağıda gerekçesiyle listelenir; yeni seçici ya ölçek alır ya da
   * listeye girer. Artık eşleşmeyen satır testi düşürür.
   * CI'daki `quality` işi Playwright koşmaz (test / lint / typecheck / build),
   * bu yüzden dokunma hedefinin CI bekçisi bu kaynak kapısıdır; piksel ölçümü
   * QA'nın 390px yürüyüşündedir.
   */
  const TOUCH_SIZES: Record<string, readonly string[]> = {
    TabsList: ['"control"'],
    ToggleGroup: ['"control"', '"row"'],
    Toggle: ['"control"', '"row"'],
  }
  const DENSE_SELECTORS: readonly { file: string; tag: keyof typeof TOUCH_SIZES; reason: string }[] = [
    {
      file: "components/orders/order-table-column-header.tsx",
      tag: "ToggleGroup",
      reason:
        "İş emri tablosunun kolon başlığı sıralama menüsü: tablo yalnız lg+ çizilir (order-list `hidden lg:block`), telefonda kart listesi var — masaüstü yoğun süzgeç, öğeler `sm` (32px).",
    },
    {
      file: "app/design/record-patterns.tsx",
      tag: "TabsList",
      reason:
        "Tasarım vitrininin kayıt kalıbı: varsayılan `line` (28px) masaüstü yoğun sekme örneği; dokunma ölçülü karşılığı aynı sayfadaki `selector-sizes` bloğunda.",
    },
  ]
  /** Kapsam dışı: primitive'lerin kendisi ve kendi --mk-* ölçeğini taşıyan pazarlama yüzeyi. */
  const TOUCH_OUT_OF_SCOPE = [`components${sep}ui${sep}`, `components${sep}sections${sep}`, `components${sep}marketing${sep}`]

  function unsizedSelectors() {
    const rows: { file: string; tag: string; line: number }[] = []
    eachTsx(
      srcRoot,
      (path, source) => {
        const file = relative(srcRoot, path).split(sep).join("/")
        for (const tag of jsxOpeningTags(source, Object.keys(TOUCH_SIZES), path)) {
          const size = tag.attributes.get("size")
          if (!size || !TOUCH_SIZES[tag.name].includes(size)) rows.push({ file, tag: tag.name, line: tag.line })
        }
      },
      (path) => TOUCH_OUT_OF_SCOPE.some((dir) => `${relative(srcRoot, path)}${sep}`.startsWith(dir))
    )
    return rows
  }

  test("telefonda dokunulan seçici size=\"control\" alır; yoğun masaüstü istisnaları gerekçeli (#854)", () => {
    const rows = unsizedSelectors()
    // Hata çıktısı ne yapılacağını söyler (değer olarak, `reason`'da değil).
    const sizeHint = (tag: string) => (tag === "TabsList" ? 'size="control"' : 'size="control" (seçenek kartı: "row")')
    const offenders = rows.flatMap((row) => {
      const covered = DENSE_SELECTORS.some((e) => e.file === row.file && e.tag === row.tag)
      // Bir istisna satırı dosyadaki tek etiketi örter; ikinci ölçüsüz seçici yine düşer.
      const siblings = rows.filter((r) => r.file === row.file && r.tag === row.tag).length
      const at = `${row.file}:${row.line} <${row.tag}>`
      if (!covered) return [`${at} — ${sizeHint(row.tag)} ver ya da DENSE_SELECTORS'a gerekçeyle ekle`]
      if (siblings > 1) return [`${at} — DENSE_SELECTORS satırı dosyada tek etiketi örter; bu etikete ${sizeHint(row.tag)} ver`]
      return []
    })
    expect(offenders).toEqual([])

    const stale = DENSE_SELECTORS.filter((e) => !rows.some((row) => row.file === e.file && row.tag === e.tag))
    expect(stale.map((e) => `${e.file} <${e.tag}> — artık eşleşmiyor, DENSE_SELECTORS satırını sil`)).toEqual([])
    for (const e of DENSE_SELECTORS) expect(e.reason.length).toBeGreaterThan(20)
  })
})

describe("köşe yarıçapı", () => {
  const globals = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8")

  test("--radius uygulama kart değerinde (12px, #878)", () => {
    expect(globals).toContain("--radius: 0.75rem;")
  })

  test("--control-radius 12px, tek ölçek (#1529)", () => {
    expect(globals).toMatch(/(?:^|\n):root\s*\{[^}]*--control-radius: 0\.75rem;/)
    expect(globals).not.toMatch(/@media \(min-width: 768px\)\s*\{\s*:root\s*\{[^}]*--control-radius/)
  })

  test("Input, Select, Textarea, InputGroup ve Alert köşeyi değişkenden alır", () => {
    for (const file of ["./input.tsx", "./select.tsx", "./textarea.tsx", "./input-group.tsx", "./alert.tsx"]) {
      expect(read(file)).toContain("rounded-(--control-radius)")
      expect(read(file)).not.toContain("rounded-[12px]")
    }
  })
})

/**
 * #1077 — Dialog ve Sheet'in hazır kapatma düğmesi dokunma ölçüsünde (`icon`:
 * telefonda 44px, md+ 36px). Düğme `absolute top-2 right-2`, yani telefonda
 * içerik kenarından 52px'i kaplar: varsayılan `DialogHeader` (`p-4` içerikte)
 * `pr-10` ile, kendi kenar dolgusunu veren başlık (`p-0` içerik) `pr-14` ile
 * başlığı düğmenin altından çeker.
 */
describe("diyalog kapatma düğmesi dokunma ölçüsünde (#1077)", () => {
  const srcRoot = fileURLToPath(new URL("../../", import.meta.url))

  test("Dialog ve Sheet kapatma düğmesi size=icon, varsayılan başlık pr-10", () => {
    for (const [file, slot] of [["./dialog.tsx", "dialog-close"], ["./sheet.tsx", "sheet-close"]] as const) {
      const source = read(file)
      const close = source.slice(source.indexOf(`data-slot="${slot}" asChild`))
      expect(close.slice(0, close.indexOf("</Button>"))).toMatch(/size="icon"\s/)
    }
    expect(read("./dialog.tsx")).toContain('"flex flex-col gap-2 pr-10"')
  })

  /** Kendi kapatma düğmesini çizen (`showCloseButton={false}`) diyaloglar. */
  const OWN_CLOSE_BUTTON = [
    `components${sep}shared${sep}photo-lightbox.tsx`,
    `components${sep}billing${sep}manage-plan-dialog.tsx`,
  ]

  test("kenar dolgusunu kendi veren DialogHeader sağda en az pr-14 bırakır", () => {
    const offenders: string[] = []
    eachTsx(
      srcRoot,
      (path, source) => {
        for (const tag of jsxOpeningTags(source, ["DialogHeader"], path)) {
          const tokens = tag.classLiterals.join(" ").split(/\s+/)
          const ownsEdge = tokens.some((t) => /^(p|px|pl)-/.test(t))
          if (!ownsEdge) continue
          const pr = tokens.map((t) => /^pr-(\d+)$/.exec(t)?.[1]).find(Boolean)
          if (!pr || Number(pr) < 14) offenders.push(`${relative(srcRoot, path)}:${tag.line}`)
        }
      },
      (path) => path.includes(`components${sep}ui${sep}`) || OWN_CLOSE_BUTTON.some((f) => path.endsWith(f)),
    )
    expect(offenders).toEqual([])
  })
})

/**
 * #1530 — GetirBakım yönetim paneli düğme biçimi: düğme girdiyle aynı 12px köşe
 * (--control-radius), etiket 500, düz dolgu; gölge ve hover kalkışı yok.
 */
describe("düğme biçimi — GetirBakım paneli (#1530)", () => {
  const button = read("./button.tsx")
  const base = button.slice(button.indexOf("const buttonVariants = cva("), button.indexOf("    variants: {"))

  test("taban: 12px köşe ve 500 ağırlık; düğme dosyasında hap köşe yok", () => {
    expect(base).toContain("rounded-(--control-radius)")
    expect(base).toContain("font-medium")
    expect(button).not.toContain("rounded-[22px]")
    expect(button).not.toContain("rounded-full")
    expect(button).not.toMatch(/rounded-\[(?:16|18|25|26)px\]/)
  })

  test("gölge ve kalkış yok; basılma efekti transform yazar (#819)", () => {
    expect(button).not.toMatch(/shadow-(?:cta|sm|md|lg|xs)\b/)
    expect(button).not.toContain("translateY(-1px)")
    expect(button).not.toContain("-translate-y-px")
    expect(base).toContain("active:not-aria-[haspopup]:[transform:translateY(1px)]")
  })

  test("standart boyutlar köşeyi tabandan alır, küçük kutulu boyutlar 8px", () => {
    for (const size of ["default", "sm", "lg", "toolbar", "xl", "icon", "icon-sm", "icon-lg"] as const) {
      expect(cn(buttonVariants({ size }))).toContain("rounded-(--control-radius)")
    }
    for (const size of ["xs", "compact", "icon-xs", "icon-compact"] as const) {
      const classes = cn(buttonVariants({ size }))
      expect(classes).toContain("rounded-md")
      expect(classes).not.toContain("rounded-(--control-radius)")
    }
    // Alan tetikleyicisi her boyutta girdinin köşesini korur.
    expect(cn(buttonVariants({ variant: "field", size: "compact" }))).toContain("rounded-(--control-radius)")
  })
})
