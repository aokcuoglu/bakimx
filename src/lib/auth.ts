import { cache } from "react"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import {
  API_PATHNAME_HEADER,
  PATHNAME_HEADER,
  technicianApiGateDenied,
  technicianGateRedirect,
} from "@/lib/technician-route-gate"
import { prisma } from "@/lib/db"
import type { UserRole, WorkshopKind } from "@prisma/client"
import { assertFeature, assertWriteAccess, type GatedFeature } from "@/lib/plan"
import {
  assertBranchOpen,
  BRANCH_CLOSED_SESSION_MESSAGE,
  BranchClosedError,
} from "@/lib/branches/branch-open"
import { isImpersonationRevoked } from "@/lib/impersonation"
import { resolveTeamPermissions, type Permission } from "@/lib/roles"
import { isCustomerWorkshopKind } from "@/lib/workshop-kind"
import {
  AccountDeactivatedError,
  InternalWorkshopAccessError,
  PasswordChangeRequiredError,
  TechnicianApiForbiddenError,
  UnauthenticatedError,
  assertPasswordChanged,
} from "@/lib/auth-errors"

export {
  AccountDeactivatedError,
  InternalWorkshopAccessError,
  PasswordChangeRequiredError,
  TechnicianApiForbiddenError,
  UnauthenticatedError,
  assertPasswordChanged,
}

export interface AuthUser {
  id: string
  /** E-postasız (kullanıcı adıyla açılmış) hesaplarda NULL — BAK-40. */
  email: string | null
  /** Tenant içi giriş adı; e-posta ile açılmış hesaplarda NULL. */
  username: string | null
  workshopId: string
  workshopKind: WorkshopKind
  firstName: string | null
  lastName: string | null
  role: UserRole
  isActive: boolean
  /**
   * Sahibin ürettiği geçici şifreyle açılmış/sıfırlanmış hesap — kullanıcı
   * şifresini değiştirene kadar uygulamayı kullanamaz (BAK-37).
   */
  mustChangePassword: boolean
  /** Dashboard ürün turu tamamlandıysa zaman damgası; null = henüz gösterilmedi. */
  dashboardTourCompletedAt: Date | null
  /** BAK-39: Teknicyen kaydıyla eşleştirilmiş ise bu id'dir, yoksa null. */
  technicianId: string | null
  /**
   * Etkin atölyedeki ekibin izinleri. null = ekip yok, statik rol matrisi.
   * Başka atölyeye ait ekip yalnız kısıtlar: izin = ekip ∩ etkin rol matrisi (#1499).
   * Sahip için dolu olsa da `actorCan` tam yetkiyi korur.
   */
  teamPermissions?: Permission[] | null
  /** Set when this is a founder impersonation context (the real admin's id). */
  impersonatorAdminId?: string
  /** True when the impersonation context forbids tenant-data writes. */
  impersonationReadOnly?: boolean
  /**
   * Oturum çerezi kapatılmış bir şubeyi gösteriyor ve kimlik ev atölyesine düştü
   * (#1210). Yazma kapıları bu durumda sessizce BAŞKA şubeye yazmaz.
   */
  staleClosedSession?: boolean
  /** Ev atölyesi (`User.workshopId`) kapatılmış (#1210); pasif hesapta doğru hatayı seçmek için. */
  homeWorkshopClosed?: boolean
}

const USER_SELECT = {
  id: true,
  email: true,
  username: true,
  workshopId: true,
  firstName: true,
  lastName: true,
  role: true,
  isActive: true,
  mustChangePassword: true,
  dashboardTourCompletedAt: true,
  technicianId: true,
  workshop: { select: { kind: true, closedAt: true } },
  team: { select: { workshopId: true, permissions: true } },
} as const

function toAuthUser(
  row: {
    role: UserRole
    workshop: { kind: WorkshopKind; closedAt: Date | null }
    team: { workshopId: string; permissions: string[] } | null
    [key: string]: unknown
  },
  workshopKind: WorkshopKind,
  effectiveWorkshopId: string,
): AuthUser {
  const { workshop: homeWorkshop, team, ...identity } = row
  const teamPermissions = resolveTeamPermissions(team, effectiveWorkshopId, row.role)
  return {
    ...(identity as Omit<AuthUser, "workshopKind" | "teamPermissions" | "homeWorkshopClosed">),
    workshopKind,
    teamPermissions,
    homeWorkshopClosed: homeWorkshop.closedAt !== null,
  }
}

/**
 * Oturum çerezini + impersonation katmanını okur.
 *
 * Yalnızca ÇEREZ OKUMA hataları burada yutulur: istek kapsamı dışında (cron,
 * script, build) `cookies()` fırlatır ve orada "oturum yok" doğru cevaptır.
 * Veritabanı hataları bilerek bu kapsamın DIŞINDA bırakılmıştır — onlar
 * `getCurrentUser()`'dan yukarı fırlar (bkz. auth-session-errors.test.ts).
 */
async function readSessionState() {
  try {
    const { getSession, getImpersonationOverlay } = await import("@/lib/session")
    const overlay = await getImpersonationOverlay()
    const session = await getSession()
    return { session, overlay }
  } catch {
    return null
  }
}

/**
 * Bayat şube çerezini ev atölyesine yerinde eşitler; kimlik damgaları korunur.
 *
 * Sınırlar (kabul edilmiş):
 * - Çerez yalnız Route Handler / Server Action'da yazılabilir. Server Component'te
 *   `cookies().set` fırlatır; orada eşitleme atlanır ve çerez ilk Route Handler ya
 *   da Server Action'da düzelir. O zamana dek her istek tek üyelik sorgusu yineler.
 * - Yarış: `save()` oturumu istek başında okunduğu hâliyle baştan mühürler; eşzamanlı
 *   bir çıkış ya da şube geçişi bir istek boyunca ezilebilir. Bu yalnız çerez bayatken
 *   olur ve çözümleme zaten ev atölyesine düştüğü için yetki genişlemez.
 * - Hata güvenlidir: salt-okunur çerez hatası yutulur, başkası loglanır ama
 *   fırlatılmaz — kimlik çözümlemesi çoktan ev atölyesine düşmüştür.
 */
async function healStaleSessionCookie(
  session: { workshopId?: string; role?: string; save: () => Promise<void> },
  homeWorkshopId: string,
  homeRole: string,
) {
  try {
    session.workshopId = homeWorkshopId
    session.role = homeRole
    await session.save()
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    if (
      error instanceof Error &&
      (error.name === "ReadonlyRequestCookiesError" || message.startsWith("Cookies can only be modified"))
    ) {
      return
    }
    console.error("[auth] bayat şube çerezi eşitlenemedi", error)
  }
}

/**
 * Çerezdeki `session.role` çözülen rolden farklıysa eşitler (#1490): rolü yükseltilen
 * usta, çıkış yapmadan ofis adreslerine ulaşsın (middleware hızlı yolu çerezi okur).
 * Sınırlar `healStaleSessionCookie` ile aynıdır: çerez yalnız Route Handler / Server
 * Action'da yazılabilir, Server Component'te salt-okunur hatası yutulur. Teknisyen
 * sayfaları API çağırdığı için eşitleme pratikte ilk çağrıda olur. Kapı kararı bu
 * eşitlemeye bağlı DEĞİLDİR — kapı veritabanı rolünü kendisi okur.
 *
 * Yalnız çerezde rol ZATEN varsa eşitlenir: rolsüz oturum (ör. platform yöneticisi
 * Google SSO, `admin/google/callback`) bilerek rolsüzdür; ona `User.role` yazmak
 * `staff`/`usta` yöneticiyi middleware'de `/technician`'a kilitlerdi.
 *
 * Yarış (`healStaleSessionCookie` ile aynı, #1229): `save()` oturumu istek başında
 * okunduğu hâliyle baştan mühürler; eşzamanlı bir çıkış ya da şube geçişi bir istek
 * boyunca ezilebilir. Yalnız çerez bayatken olur ve yazılan rol DB'den çözülendir,
 * yani yetki genişlemez.
 */
async function healSessionRole(
  session: { role?: string; save: () => Promise<void> },
  resolvedRole: string,
) {
  if (!session.role || session.role === resolvedRole) return
  try {
    session.role = resolvedRole
    await session.save()
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    if (
      error instanceof Error &&
      (error.name === "ReadonlyRequestCookiesError" || message.startsWith("Cookies can only be modified"))
    ) {
      return
    }
    console.error("[auth] oturum rolü eşitlenemedi", error)
  }
}

/**
 * Etkin kullanıcı, ya da oturum yoksa null.
 *
 * DİKKAT — null "kimlik çözülemedi" demektir, "altyapı çökük" demek DEĞİLDİR.
 * Bu ayrım kritiktir: eskiden DB hatası da null'a düşüyordu ve saniyelik bir
 * kesinti, o an sitede olan herkesi çıkışa yolluyordu. Artık DB hatası yukarı
 * fırlar ve hata sınırı "tekrar deneyin" ekranı gösterir.
 */
const resolveCurrentUser = cache(async function resolveCurrentUser(): Promise<AuthUser | null> {
  const state = await readSessionState()
  if (!state) return null
  const { session, overlay } = state

  // Impersonation overlay wins: resolve the EFFECTIVE user as the target. The
  // whole app scopes to the target tenant via the returned workshopId — no
  // per-query changes. The real admin identity stays on the overlay (audit).
  //
  // BAK-96 — overlay tek başına YETMEZ: çerez durumsuz olduğu için iptal
  // (`revokedAt`) yalnız DB'de görünür. Kontrol BİLEREK `readSessionState`'in
  // try/catch'i DIŞINDADIR; orada olsaydı bir DB hatası "oturum yok"a düşer ve
  // herkesi çıkışa yollardı (bkz. auth-session-errors.test.ts).
  if (overlay && !(await isImpersonationRevoked(overlay.sessionId))) {
    const target = await prisma.user.findUnique({
      where: { id: overlay.targetUserId },
      select: USER_SELECT,
    })
    if (target) {
      return {
        ...toAuthUser(target, target.workshop.kind, target.workshopId),
        impersonatorAdminId: overlay.adminUserId,
        impersonationReadOnly: overlay.readOnly,
      }
    }
    // Target vanished — fall through to the real session rather than 500.
  }

  if (!session?.userId) return null

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: USER_SELECT,
  })

  if (!user) return null

  const sessionWorkshopId = session.workshopId

  // Prefer session workshop when it differs from the User mirror (multi-branch switch).
  // Membership is required; stale session workshopIds fall back to the mirrored home.
  // Ekip kendi atölyesine bağlıdır; başka şubede yalnız kısıtlar (rol matrisiyle kesişir, #1499).
  if (sessionWorkshopId && sessionWorkshopId !== user.workshopId) {
    // Tek sorgu: (userId, workshopId) benzersizdir. Üyelik yoksa ya da pasifse
    // ayrıca "kapalı şube mi?" sorusu sorulmaz (#1229).
    const membership = await prisma.workshopMembership.findFirst({
      where: { userId: user.id, workshopId: sessionWorkshopId },
      select: {
        role: true,
        isActive: true,
        workshop: { select: { kind: true, closedAt: true } },
      },
    })
    // #1176: kapatılmış şubeye geçiş oturumu tutmaz; ev atölyesine düşer.
    if (membership?.isActive && membership.workshop.kind === "customer" && !membership.workshop.closedAt) {
      const base = toAuthUser(user, membership.workshop.kind, user.workshopId)
      await healSessionRole(session, membership.role)
      return {
        ...base,
        technicianId: null, // #1500: ev atölyesinin teknisyen bağı şubede taşınmaz
        workshopId: sessionWorkshopId,
        role: membership.role,
        workshopKind: membership.workshop.kind,
        teamPermissions: resolveTeamPermissions(user.team, sessionWorkshopId, membership.role),
      }
    }
    // Üyelik yok: çerez kapatılmış bir şubeyi mi gösteriyor? (#1210) Kullanıcı yine
    // ev atölyesine düşer ama işaretlenir; çerez bilerek düzeltilmez (layout karar verir).
    if (membership?.workshop.closedAt) {
      return { ...toAuthUser(user, user.workshop.kind, user.workshopId), staleClosedSession: true }
    }
    // Kapanış dışı bayat çerez (üyelik kaldırıldı/pasif): ev atölyesine bir kez eşitle (#1229).
    await healStaleSessionCookie(session, user.workshopId, user.role)
  } else {
    await healSessionRole(session, user.role)
  }

  return toAuthUser(user, user.workshop.kind, user.workshopId)
})

/**
 * Teknisyen rota kapısı, sayfa render yolunda (#1490). Layout yumuşak gezinmede ve RSC
 * isteklerinde yeniden render olmaz (Next yalnız değişen segmentten başlar) ve middleware
 * çerezdeki bayat rolü okur; her sayfanın çağırdığı kimlik çözümlemesi bu yüzden kapıyı
 * burada da uygular. `redirect()` fırlatır — çağrı `try` dışındadır.
 *
 * Bilinçli kararlar:
 * - Server Action'larda da UYGULANIR; `next-action` başlığına güvenilmez: Next onu yalnız
 *   POST'ta action sayar, ama başlığı istemci her istekte gönderebilir (soft-nav GET'e
 *   eklenip kapıyı atlatırdı) ve revalidate eden bir action sayfayı aynı istekte yeniden
 *   render eder. Action içinde `redirect()` Next'te yerel desteklenir; `resolveGate`
 *   tanınmayan hatayı yeniden fırlatır, yani yönlendirme toast'a çevrilmez. Hatayı
 *   yutan bir `try/catch` action'ı düşürür — kapalı-başarısızlık, kabul edilmiş.
 * - Route Handler'larda yol başlığı yoktur (middleware `/api` dalında başlığı siler) → karar yok.
 * - Taklit ve iç atölye (satış danışmanı/yönetici) oturumları muaftır.
 */
async function enforceTechnicianPageGate(user: AuthUser | null) {
  if (!user || !user.isActive || user.impersonatorAdminId) return
  if (!isCustomerWorkshopKind(user.workshopKind)) return
  let pathname: string | null = null
  try {
    const requestHeaders = await headers()
    pathname = requestHeaders.get(PATHNAME_HEADER)
  } catch {
    return // istek kapsamı dışı (cron, betik, test): karar yok
  }
  const target = technicianGateRedirect({ dbRole: user.role, pathname })
  if (target) redirect(target)
}

/**
 * Teknisyen `/api` kapısı (#1497): middleware `/api` isteklerinde yolu `API_PATHNAME_HEADER`
 * ile iletir; DB rolü usta/cirak/staff ise teknisyene açık olmayan uç 403 olur (redirect değil,
 * route handler'da yönlendirme anlamsız). `getCurrentUser`/`resolveCurrentUser`ın fırlatmama
 * sözleşmesi korunur: kapı yalnız `requireIdentity`de. Taklit ve iç atölye oturumları muaftır.
 */
async function enforceTechnicianApiGate(user: AuthUser) {
  if (user.impersonatorAdminId || !isCustomerWorkshopKind(user.workshopKind)) return
  let apiPathname: string | null = null
  try {
    apiPathname = (await headers()).get(API_PATHNAME_HEADER)
  } catch {
    return // istek kapsamı dışı (cron, betik, test): karar yok
  }
  if (technicianApiGateDenied({ dbRole: user.role, apiPathname })) {
    throw new TechnicianApiForbiddenError()
  }
}

export const getCurrentUser = cache(async function getCurrentUser(): Promise<AuthUser | null> {
  const user = await resolveCurrentUser()
  await enforceTechnicianPageGate(user)
  return user
})

/** Active identity gate shared by tenant and internal account/security actions. */
export async function requireIdentity(): Promise<AuthUser> {
  const user = await getCurrentUser()
  if (!user) {
    throw new UnauthenticatedError()
  }
  // A seat deactivated mid-session must lose access immediately (not just at the
  // next login). Gating here covers every server action / page using requireAuth.
  if (!user.isActive) {
    // #1210: kapatma kullanıcıyı pasifler; neden şube kapanışıysa hata sınırı
    // `BRANCH_CLOSED` digest'iyle layout'un çıkış/geçiş kararına yollar.
    if (user.homeWorkshopClosed) throw new BranchClosedError()
    throw new AccountDeactivatedError()
  }
  await enforceTechnicianApiGate(user)
  return user
}

/** Tenant application gate. Internal staff can never cross this boundary. */
export async function requireAuth(): Promise<AuthUser> {
  const user = await requireIdentity()
  if (!isCustomerWorkshopKind(user.workshopKind)) {
    throw new InternalWorkshopAccessError()
  }
  return user
}

/**
 * Şubeye özel veri okuyan/yazan her yol için: bayat kapalı-şube oturumunda
 * fırlatır (#1228). `requireAuth()` bu durumda ev atölyesine düşüp sessizce
 * başka şubenin verisini döndürürdü; hata sınırı `BRANCH_CLOSED` digest'iyle
 * layout'un çıkış/geçiş kararına yollar.
 */
export async function requireBranchAuth(): Promise<AuthUser> {
  const user = await requireAuth()
  if (user.staleClosedSession) throw new BranchClosedError(BRANCH_CLOSED_SESSION_MESSAGE)
  return user
}

/**
 * Returns the current user with workshop data.
 * Throws if user or workshop is missing.
 * Use this for actions that need both user and workshop context.
 */
export async function getCurrentUserWithWorkshop() {
  const user = await requireAuth()
  // #1210: kapatma sonrası bayat sekme, çözümleme ev atölyesine düştüğü için
  // sessizce başka şubeye yazardı. Tüm yazma kapıları ve okuma sayfaları buradan
  // geçer; layout `getCurrentUser`i kullanır ve toparlamayı kendisi yapar.
  if (user.staleClosedSession) throw new BranchClosedError(BRANCH_CLOSED_SESSION_MESSAGE)
  const workshop = await prisma.workshop.findUnique({
    where: { id: user.workshopId },
  })
  if (!workshop) {
    throw new Error("Workshop not found — hesabınızla ilişkili bir iş yeri bulunamadı")
  }
  // #1176: kapatma üyelikleri pasifler; bu, kapatma anında açık kalmış oturuma karşı ikinci savunma hattı.
  assertBranchOpen(workshop)
  return { user, workshop }
}

/**
 * Like {@link getCurrentUserWithWorkshop}, but additionally enforces the plan
 * write gate: throws {@link PlanWriteLockedError} when the workshop is in the
 * read-only (plan-expired) state. Use this as the first line of any server
 * action that MUTATES tenant data, so an expired workshop can still read/list
 * everything but cannot write. Read-only actions should keep using
 * `requireBranchAuth()` / `getCurrentUserWithWorkshop()` (bare `requireAuth()`
 * does not reject a stale closed-branch session, #1228). Billing/purchase and auth
 * actions must stay exempt so a locked workshop can recover by paying.
 */
/**
 * Yazma yapan her server action'ın kapısı (#183).
 *
 * `permission` BİLEREK zorunlu: opsiyonel olsaydı yeni bir action eklerken
 * yazmayı unutmak sessiz bir yetki açığı olurdu. Zorunlu olduğu için derleyici
 * her çağrı yerini sınıflandırmaya zorlar.
 *
 * Sıra önemli: önce plan/abonelik yazma kilidi, sonra geçici şifre kapısı, sonra
 * rol kapısı. Böylece plan biten atölyede rol ne olursa olsun yazma yine kapalı.
 */
export async function requireWritableWorkshop(permission: Permission) {
  const { user, workshop } = await getCurrentUserWithWorkshop()
  assertWriteAccess(workshop)
  assertPasswordChanged(user)
  const { assertCan } = await import("@/lib/rbac")
  assertCan(user, permission)
  return { user, workshop }
}

/** Read gate for plan-scoped pages, queries and read-only server actions. */
export async function requireFeatureWorkshop(feature: GatedFeature) {
  const { user, workshop } = await getCurrentUserWithWorkshop()
  assertFeature(workshop, feature)
  return { user, workshop }
}

/** Mutation gate: subscription, password, RBAC and feature checks in one call. */
export async function requireWritableFeatureWorkshop(
  permission: Permission,
  feature: GatedFeature
) {
  const result = await requireWritableWorkshop(permission)
  assertFeature(result.workshop, feature)
  return result
}

/**
 * Asserts that the given entity belongs to the specified workshop.
 * Verifies:
 *  - entity is not null/undefined
 *  - entity.workshopId matches the provided workshopId
 *
 * Returns the entity if valid. Throws a descriptive error if access is denied.
 * This is a synchronous helper — call it after obtaining both entity and workshopId.
 */
export function assertWorkshopAccess<T extends { workshopId: string }>(
  entity: T | null | undefined,
  workshopId: string,
  entityLabel: string
): T {
  if (!entity) {
    throw new Error(`${entityLabel} bulunamadı`)
  }
  if (entity.workshopId !== workshopId) {
    throw new Error(`${entityLabel} bu iş yerine ait değil`)
  }
  return entity
}

/**
 * Checks if a given user is already authenticated on the server side.
 * Use in SSR layouts/pages that might render auth pages.
 */
export async function isAuthenticated(): Promise<boolean> {
  const user = await getCurrentUser()
  return user !== null
}
