import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

test("(app) layout kapalı şubeyi plan kilidinden ÖNCE çözer (#1210)", () => {
  const src = read("src/app/(app)/layout.tsx")
  expect(src).toContain("closedAt: true")
  const plan = src.indexOf("planClosedSessionRecovery(")
  expect(plan).toBeGreaterThan(-1)
  expect(plan).toBeLessThan(src.indexOf("isPlanExpiredLock(plan.lockReason)"))
  expect(src).toContain("BranchClosedNotice")
})

test("hata sınırları kapalı şubeyi ortak bileşenle tanır ve tam yükleme ile kurtarır (#1210)", () => {
  for (const path of ["src/app/(app)/error.tsx", "src/app/(app)/technician/orders/[id]/error.tsx"]) {
    expect(read(path)).toContain("isBranchClosedError(")
  }
  const shared = read("src/components/branches/branch-closed-boundary.tsx")
  expect(shared).toContain("BRANCH_CLOSED_DIGEST")
  expect(shared).toContain("recoverFromBranchClosed(")
  expect(shared).not.toContain("window.location.replace")
  const recovery = read("src/components/layout/full-page-recovery.tsx")
  expect(recovery).toContain("useStalledRecovery(")
  expect(recovery).not.toMatch(/from "next\/link"/)
  expect(recovery).toMatch(/<a ref=\{linkRef\} href=\{exitHref\}>/)
  expect(read("src/hooks/use-stalled-recovery.ts")).toContain("watchBranchClosedRecovery(")
  expect(shared).toContain('exitHref="/"')
  expect(shared).toContain("Ana sayfaya git")
  expect(shared).not.toMatch(/from "next\/link"/)
})

test("yazma kapılarının ortak noktası bayat kapalı şube çerezinde fırlatır (#1210)", () => {
  const src = read("src/lib/auth.ts")
  const body = src.slice(src.indexOf("export async function getCurrentUserWithWorkshop"))
  expect(body.indexOf("staleClosedSession")).toBeGreaterThan(-1)
  expect(body.indexOf("staleClosedSession")).toBeLessThan(body.indexOf("prisma.workshop.findUnique"))
})

test("giriş formu kapalı şube bildirimini bilir (#1210)", () => {
  expect(read("src/components/auth/login-form.tsx")).toContain("branch_closed:")
})

test("saf kurtarma kuralı veritabanına bağlanmaz (#1210)", () => {
  expect(read("src/lib/branches/closed-session.ts")).not.toContain("@/lib/db")
})

test("getAppData kapalı/bayat şubede yönlendirmez, BranchClosedError fırlatır (#1210)", () => {
  const src = read("src/app/(app)/data.ts")
  expect(src).toContain("user.staleClosedSession")
  expect(src).toContain("if (workshop?.closedAt) throw new BranchClosedError()")
  expect(src).not.toMatch(/closedAt\)\s*redirect\(/)
  // Pasif hesap yine "devre dışı" yönlendirmesini alır, ama kapalı şube kontrolünden SONRA.
  expect(src.indexOf("closedAt")).toBeLessThan(src.indexOf("!user.isActive"))
})

test("pasif kullanıcı: taklitte bilgi ekranı, gerçek kullanıcı session_inactive ile çıkar (#1230)", () => {
  const src = read("src/app/(app)/layout.tsx")
  const start = src.indexOf("if (user && !user.isActive)")
  const end = src.indexOf("if (!user) {")
  const block = src.slice(start, end)
  expect(block).toContain("<UserInactiveScreen />")
  expect(block.indexOf("user.impersonatorAdminId")).toBeLessThan(
    block.indexOf("SESSION_INACTIVE_REASON"),
  )
  expect(block).not.toContain("SESSION_INVALID_REASON")
  expect(src.slice(end, end + 120)).toContain("SESSION_INVALID_REASON")
  const data = read("src/app/(app)/data.ts")
  expect(data).toContain("!user.isActive && user.impersonatorAdminId) throw new UserInactiveError()")
  expect(read("src/app/(app)/error.tsx")).toContain("isUserInactiveError(")
  const boundary = read("src/components/layout/user-inactive-boundary.tsx")
  expect(boundary).toContain("FullPageRecovery")
  expect(boundary).toContain("window.location.reload()")
  expect(boundary).toContain("Sayfayı yenile")
})

test("pasif kullanıcı yüzeyleri taklitten çıkışı sunar; yalnız taklitte erişilir (#1345)", () => {
  const button = read("src/components/layout/exit-impersonation-button.tsx")
  expect(button).toContain("stopImpersonation")
  expect(button).toContain("Taklitten çık")
  expect(button).toContain('from "@/app/admin/impersonation-actions"')
  const boundary = read("src/components/layout/user-inactive-boundary.tsx")
  expect(boundary).toContain("secondaryAction={<ExitImpersonationButton />}")
  expect(read("src/components/layout/user-inactive-screen.tsx")).toContain("<ExitImpersonationButton />")
  // Düğme koşulsuz çizilir; güvencesi iki yüzeyin de yalnız taklitte açılması.
  const data = read("src/app/(app)/data.ts")
  expect(data.match(/new UserInactiveError\(/g)).toHaveLength(1)
  expect(data).toContain("!user.isActive && user.impersonatorAdminId) throw new UserInactiveError()")
  const layout = read("src/app/(app)/layout.tsx")
  const screen = layout.indexOf("<UserInactiveScreen />")
  const gate = layout.lastIndexOf("if (user.impersonatorAdminId) {", screen)
  expect(gate).toBeGreaterThan(-1)
  // Ekran doğrudan taklit dalının içinde: araya yalnız `return (<>` ve bant girer.
  expect(layout.slice(gate + "if (user.impersonatorAdminId) {".length, screen)).toMatch(
    /^\s*return \(\s*<>\s*<ImpersonationBanner [^\n]*\/>\s*$/,
  )
  expect(layout.match(/<UserInactiveScreen \/>/g)).toHaveLength(1)
  // Ek eylem yalnız takılınca, çıkış kontrolünün yanında.
  const recovery = read("src/components/layout/full-page-recovery.tsx")
  expect(recovery).toContain("{secondaryAction}")
  // Telefonda tam genişlik, sm+ içerik genişliği.
  expect(recovery).toContain("[&>*]:w-full sm:[&>*]:w-auto")
  expect(button).toContain('className="w-full sm:w-auto"')
})

test("birleştirme onayı kapalı-şube reddinde tam sayfa kurtarma başlatır (#1345)", () => {
  const src = read("src/components/customers/merge-preview.tsx")
  const confirm = src.slice(src.indexOf("function confirm()"), src.indexOf("const deleted ="))
  expect(confirm).toContain("isBranchClosedDigestError(err)")
  expect(confirm).toContain("setRedirecting(true)")
  expect(src).toContain("<BranchClosedRedirectStatus stalled={stalled} />")
  // Takılınca odak tek çıkış yoluna taşınır (FullPageRecovery ile aynı).
  // Durum bileşeni paylaşıldı (#1231); satın alma sihirbazı da aynısını kullanır.
  expect(src).toContain('from "@/components/branches/branch-closed-redirect-status"')
  const status = read("src/components/branches/branch-closed-redirect-status.tsx")
  expect(status).toContain('role="status"')
  expect(status).toContain("BRANCH_CLOSED_REDIRECT_MESSAGE")
  expect(status).toContain("if (stalled) linkRef.current?.focus()")
  expect(status).toContain('<a ref={linkRef} href="/">Ana sayfaya git</a>')
})

test("kapalı-şube oturum notu bir kez duyurulur ve klavyeyle ulaşılır (#1345)", () => {
  const note = read("src/components/branches/branch-closed-session-note.tsx")
  expect(note).toContain('role={announce ? "alert" : undefined}')
  expect(note).toContain('className="underline underline-offset-4"')
  const src = read("src/components/parts/part-search-input.tsx")
  // Popup portal'da: canlı not girdinin altında, popup'ın DIŞINDA durur.
  const content = src.indexOf("<AutocompleteContent")
  const live = src.indexOf('<BranchClosedSessionNote className="mt-1.5" />')
  expect(live).toBeGreaterThan(-1)
  expect(live).toBeLessThan(content)
  // Popup kopyası duyurulmaz ve arama sürerken sökülmez (tuş vuruşunda yeniden bağlanmasın).
  expect(src).toContain("<BranchClosedSessionNote announce={false}")
  expect(src).not.toMatch(/SessionClosed && !\w*[sS]earching/)
  // Tek not: GetirBakım ya da BakımX reddi aynı bayrağa birleşir (#1355).
  expect(src).toContain("getirbakimSessionClosed || bakimxSessionClosed")
  // Kapalı oturumda "Eşleşen parça yok" satırı notla yarışmaz (#1355 QA).
  expect(src).toMatch(/\{!catalogSessionClosed && \(\s*<AutocompleteEmpty/)
  const results = read("src/components/parts/tecdoc-search-results.tsx")
  expect(results).toContain("{sessionClosed && <BranchClosedSessionNote")
  expect(read("src/components/parts/tecdoc-part-picker.tsx")).toContain("bakimxSessionClosed={bakimxSessionClosed}")
  expect(results).toContain("!anyPending && !sessionClosed && categories.length > 0")
  expect(read("src/components/parts/tecdoc-part-picker.tsx")).toContain("bakimxOnly && bakimxCategoriesClosed ? (")
})

test("Toaster tekil başlıklı toast'ları tekilleştirir (#1345)", () => {
  const src = read("src/components/ui/sonner.tsx")
  expect(src).toContain("duplicateToastIds(")
  expect(src).toContain("SINGLETON_TOAST_TITLES = [BRANCH_CLOSED_SESSION_MESSAGE]")
})

describe("(app) dışı yüzeyler (#1231)", () => {
  test("checkout getAppData'nın kapalı şube hatasını layout kurtarmasına devreder", () => {
    expect(read("src/app/checkout/page.tsx")).toContain("getAppData().catch(redirectClosedBranchToRecovery)")
  })

  test("onboarding layout kapalı şubeyi pasif ve kurulum kontrollerinden ÖNCE devreder", () => {
    const src = read("src/app/onboarding/layout.tsx")
    expect(src).toContain("closedAt: true")
    const first = src.indexOf("closedSessionNeedsLayoutRecovery(")
    expect(first).toBeGreaterThan(-1)
    expect(first).toBeLessThan(src.indexOf("!user.isActive"))
    expect(first).toBeLessThan(src.indexOf("isOnboardingPending("))
    expect(src.indexOf("closedSessionNeedsLayoutRecovery(user, workshop)")).toBeLessThan(
      src.indexOf("isOnboardingPending("),
    )
  })

  test("satın alma sihirbazı kapalı-şube reddinde tam sayfa kurtarma başlatır ve kilitli kalır", () => {
    const src = read("src/components/billing/purchase-wizard.tsx")
    expect(src).toContain("isBranchClosedDigestError(")
    expect(src).toContain("useStalledRecovery(recoverFromBranchClosed, redirecting)")
    // Yönlendirme hata değil: yıkıcı uyarı yerine paylaşılan durum, gönder düğmesinin altında.
    const status = src.indexOf("<BranchClosedRedirectStatus stalled={stalled} />")
    expect(status).toBeGreaterThan(src.indexOf("onClick={submit}"))
    expect(src).not.toContain("BRANCH_CLOSED_REDIRECT_MESSAGE")
    // Kurtarma yolunda finally kilidi açmaz; geri ve gönder kapalı kalır.
    const fin = src.slice(src.indexOf("} finally {"), src.indexOf("} finally {") + 200)
    expect(fin).toContain("if (!recovering)")
    expect(src.match(/disabled=\{loading \|\| redirecting\}/g)?.length ?? 0).toBeGreaterThanOrEqual(3)
  })

  test("TAMI geri çağrısı oturumsuz kalır", () => {
    const src = read("src/app/api/payments/tami/callback/route.ts")
    expect(src).not.toMatch(/from "@\/lib\/auth"/)
    expect(src).not.toMatch(/from "@\/lib\/session"/)
  })
})

test("parça arama kutusu TecDoc/stok/eşleşme reddini tek notta toplar (#1381)", () => {
  const src = read("src/components/parts/part-search-input.tsx")
  expect(src).toContain("tecdocSessionClosed || stockSessionClosed")
  expect(src).toContain("isBranchClosedSessionError(err)) setTecdocSessionClosed(true)")
  expect(src).toContain("isBranchClosedSessionError(err)) setStockSessionClosed(true)")
  expect(src.split("<BranchClosedSessionNote")).toHaveLength(3)
  expect(src.split("announce={false}")).toHaveLength(2)
  const sheet = read("src/components/technician/purchase-form-sheet.tsx")
  expect(sheet).toContain("sessionClosed={matchSessionClosed}")
  expect(sheet).not.toContain("BranchClosedSessionNote")
  expect(read("src/lib/parts/use-part-number-match.ts")).toContain("isBranchClosedSessionError(")
})
