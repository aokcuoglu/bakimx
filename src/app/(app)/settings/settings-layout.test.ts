import { expect, test, describe } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  ACCOUNT_SETTINGS_ITEMS,
  SETTINGS_NAV_GROUPS,
  SETTINGS_TAB_REDIRECTS,
  WORKSPACE_SETTINGS_ITEMS,
  matchesSettingsNavItem,
} from "@/lib/settings-nav"

/**
 * #673 — Ayarlar path-based IA.
 *
 * Sekme şeridi kaldırıldı; sol nav grupları `settings-nav.ts` kaynaklı.
 * Hub `?tab=` değerlerini path'lere yönlendirir.
 */

const SETTINGS_DIR = import.meta.dir
const hubSource = readFileSync(join(SETTINGS_DIR, "page.tsx"), "utf8")
const navSource = readFileSync(join(process.cwd(), "src/lib/settings-nav.ts"), "utf8")

describe("Ayarlar hub yönlendirmesi", () => {
  test("hub SETTINGS_TAB_REDIRECTS kullanır ve varsayılan hesap ayarları", () => {
    expect(hubSource).toContain("SETTINGS_TAB_REDIRECTS")
    expect(hubSource).toContain('redirect("/settings/account")')
    expect(hubSource).not.toContain("SettingsTabs")
    expect(hubSource).not.toMatch(/<AppShell\b/)
  })

  test("eski ?tab= değerleri path'lere map edilir", () => {
    expect(SETTINGS_TAB_REDIRECTS.profile).toBe("/settings/general")
    expect(SETTINGS_TAB_REDIRECTS.team).toBe("/settings/members-and-teams/members")
    expect(SETTINGS_TAB_REDIRECTS.branding).toBe("/settings/branding")
  })
})

describe("Ayarlar nav IA", () => {
  test("iki grup: hesap + çalışma alanı", () => {
    expect(SETTINGS_NAV_GROUPS).toHaveLength(2)
    expect(SETTINGS_NAV_GROUPS[0]?.label).toBe("Kişisel")
    expect(SETTINGS_NAV_GROUPS[1]?.label).toBe("Çalışma alanı")
  })

  test("hesap profili ayrı, paketler ve faturalandırma çalışma alanında", () => {
    expect(ACCOUNT_SETTINGS_ITEMS.map((i) => i.href)).toEqual([
      "/settings/account",
      "/settings/referrals",
    ])
    expect(ACCOUNT_SETTINGS_ITEMS.find((i) => i.href === "/settings/referrals")?.manageOnly).toBe(true)
    expect(WORKSPACE_SETTINGS_ITEMS.map((i) => i.href)).toContain("/settings/plans")
    expect(WORKSPACE_SETTINGS_ITEMS.map((i) => i.href)).toContain("/settings/billing")
  })

  test("çalışma alanı genel ve ekip path'leri mevcut", () => {
    const hrefs = WORKSPACE_SETTINGS_ITEMS.map((i) => i.href)
    expect(hrefs).toContain("/settings/general")
    expect(hrefs).toContain("/settings/members-and-teams/members")
    expect(hrefs).toContain("/settings/security")
  })

  test("üyeler ve ekipler aynı ayar menüsü kaydıyla eşleşir", () => {
    const item = WORKSPACE_SETTINGS_ITEMS.find((entry) => entry.href === "/settings/members-and-teams/members")!
    expect(matchesSettingsNavItem(item, "/settings/members-and-teams/members")).toBe(true)
    expect(matchesSettingsNavItem(item, "/settings/members-and-teams/teams")).toBe(true)
    expect(matchesSettingsNavItem(item, "/settings/members-and-teams/teams/team-1/members")).toBe(true)
    expect(matchesSettingsNavItem(item, "/settings/members-and-teams-other")).toBe(false)
  })

  test("nav kaynağı settings-nav.ts'de tanımlı", () => {
    expect(navSource).toContain("SETTINGS_NAV_GROUPS")
    expect(navSource).toContain("ACCOUNT_SETTINGS_ITEMS")
    expect(navSource).toContain("WORKSPACE_SETTINGS_ITEMS")
  })
})

describe("Ayarlar kabuğu e-santral kalıbında (#1071)", () => {
  const shellSource = readFileSync(join(process.cwd(), "src/components/layout/app-shell.tsx"), "utf8")
  const settingsNavSource = readFileSync(join(process.cwd(), "src/components/settings/settings-nav.tsx"), "utf8")

  test("ayarlar ayrı sidebar modülü ve bg-card içerik zemini kullanmaz", () => {
    expect(shellSource).not.toContain("settings-sidebar.module.css")
    expect(shellSource).not.toMatch(/inSettings\s*&&\s*"bg-card"/)
  })

  test("ayar menüsü satır/ikon/grup ölçülerini kabuk CSS'inden alır", () => {
    expect(settingsNavSource).not.toMatch(/h-7|rounded-\[9px\]|size-4"\s*\/>\s*<span/)
    expect(settingsNavSource).toContain("shellStyles.search")
  })
})

describe("Ayarlar kenar çubuğu koyu tema (#1078)", () => {
  const shellCss = readFileSync(join(process.cwd(), "src/components/layout/app-shell.module.css"), "utf8")
  const navTsx = readFileSync(join(process.cwd(), "src/components/settings/settings-nav.tsx"), "utf8")

  test("ikincil metin kabuk değişkeninden gelir, koyuda bir ton açılır (AA 4.5:1)", () => {
    expect(shellCss).toMatch(/--sidebar-muted:\s*var\(--muted-foreground\)/)
    expect(shellCss).toMatch(/:global\(\.dark\) \.sidebar\s*\{[^}]*--sidebar-muted:[^}]*muted-foreground-strong/)
    expect(shellCss).toMatch(/\.search::placeholder\s*\{[^}]*var\(--sidebar-muted\)/)
  })

  test("boş arama durumu çıplak text-muted-foreground kullanmaz", () => {
    expect(navTsx).toContain("shellStyles.searchEmpty")
    expect(navTsx).not.toMatch(/className="[^"]*text-muted-foreground[^"]*">Eşleşen/)
  })
})

test("üst yol /settings/members-and-teams üyeler sayfasına yönlendirir (#1500)", () => {
  const src = readFileSync(join(process.cwd(), "src/app/(app)/settings/members-and-teams/page.tsx"), "utf8")
  expect(src).toContain('redirect("/settings/members-and-teams/members")')
})
