import { BRANCH_CLOSED_CODE, BRANCH_CLOSED_SESSION_MESSAGE } from "@/lib/branches/branch-open"

/**
 * Bayat kapalı-şube oturumunda (#1282) iş yeri API rotaları (okuma ve yazma) 403
 * `branch_closed` döner. İstemci fetch tüketicileri bunu genel bir hata gibi
 * göstermez: tek bir tam sayfa yüklemesiyle `/`'e gider ve (app) layout'unun
 * kapalı şube kurtarması (planClosedSessionRecovery) oturumu açık şubeye geçirir
 * (#1292). İstemcinin iş yeri `/api` çağrıları bu yardımcıdan geçer (#1294; kapı:
 * `branch-closed-fetch-coverage.test.ts`).
 *
 * Neden `/`: kayıt sayfaları kapalı şubeye aittir, olduğu yerde yenilemek aynı
 * 403'e düşerdi.
 *
 * Neden hiç çözülmeyen söz (never-settling): çağıran `.then`/`await` zincirine
 * hata ya da boş sonuç akıp bir hata/boş durum yanıp sönmesin; `use-order-sync`
 * içindeki `inFlightRef` de true kalır ve yoklama durur. Sayfa zaten
 * değiştiriliyor.
 *
 * Gezinme iptal edilebilir (beforeunload korumaları: kullanıcı "Kal" derse sayfa
 * yaşar). Bu yüzden kurtarma kilidi `BRANCH_CLOSED_REARM_MS` sonra yeniden kurulur
 * ve o sürede bekletilen çağrılar `BRANCH_CLOSED_SESSION_MESSAGE` ile reddedilir:
 * çağıranın mevcut catch/finally'si çalışır, düğmeler sonsuza dek dönmez. Aynı anda
 * reddedilen çağrıların her biri aynı metni toast'larsa `Toaster` yalnız ilkini
 * bırakır (`duplicateToastIds`, #1345).
 *
 * Sunucuda (`window` yok) `branchFetch` düz `fetch`tir: yanıtı olduğu gibi döner,
 * kilide dokunmaz (#1294).
 *
 * Çağrı yeri kuralı (#1303): `try { …branchFetch(…) } catch { toast.error("…") }` o
 * reddi sabit metinle yutardı ("Bir hata oluştu" ekranda, düğme sessizce açılır).
 * Catch gövdesi metni `branchFetchErrorMessage(err, "<yedek metin>")` ile kurar; kapı:
 * `branch-closed-catch-coverage.test.ts`. Yabancı `err.message` ("Failed to fetch")
 * asla gösterilmez, yalnız kurtarma metni ya da yedek. `.catch(` zincirleri için de aynı
 * kural (#1322): `branchFetch(…).then(…).catch(() => setX("sabit metin"))` yerine
 * `.catch((err) => setX(branchFetchErrorMessage(err, "…")))`; metin basmayan (bayrak
 * yazan, sessiz) zincirler serbesttir.
 *
 * Catch'i bilinçli sunucu mesajını da göstermeliyse (`UserFacingError`, `ScanError`,
 * `SupplierResponseError`) `userErrorMessage(err, "yedek")` (`@/lib/user-error`, #1354) kullan:
 * kurtarma metnini korur, yabancı `err.message`'ı yedek metne çevirir.
 *
 * Test: `createBranchClosedRecovery` ile (`isServer: () => false` vererek); tekil
 * `branchFetch`e bun test içinde branch_closed yanıtı VERME.
 */

/** Gezinme bu sürede gerçekleşmediyse iptal edilmiş sayılır. */
export const BRANCH_CLOSED_REARM_MS = 10_000

export function isBranchClosedBody(body: unknown): boolean {
  return (
    typeof body === "object" &&
    body !== null &&
    (body as { code?: unknown }).code === BRANCH_CLOSED_CODE
  )
}

/** Yanıt 403 + `code: "branch_closed"` mı? Gövde klonlanır; çağıranın gövdesi okunabilir kalır. */
export async function isBranchClosedResponse(res: Response): Promise<boolean> {
  if (res.status !== 403) return false
  try {
    return isBranchClosedBody(await res.clone().json())
  } catch {
    return false
  }
}

type Timer = (fn: () => void, ms: number) => unknown

/** Tarayıcı dışında (`window` yok) mıyız? Sunucu kodu kurtarma kilidini hiç almaz. */
export const isServerRuntime = () => typeof window === "undefined"

export function createBranchClosedRecovery(
  navigate: (url: string) => void,
  options: { setTimer?: Timer; isServer?: () => boolean } = {},
) {
  const setTimer: Timer = options.setTimer ?? ((fn, ms) => globalThis.setTimeout(fn, ms))
  const isServer = options.isServer ?? isServerRuntime
  let recovering = false
  let held: Array<(reason: Error) => void> = []

  /** Sayfa gidene kadar çözülmeyen, yeniden kurulursa reddedilen söz. */
  function hold(): Promise<never> {
    return new Promise<never>((_, reject) => held.push(reject))
  }

  function rearm() {
    recovering = false
    const rejects = held
    held = []
    const error = new Error(BRANCH_CLOSED_SESSION_MESSAGE)
    for (const reject of rejects) reject(error)
  }

  function recover(): boolean {
    if (recovering) return false
    recovering = true
    navigate("/")
    setTimer(rearm, BRANCH_CLOSED_REARM_MS)
    return true
  }

  async function guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    // Sunucuda düz geçiş: kilit süreç genelidir; bir server action ya da sunucu
    // kütüphanesi branchFetch'e geçse bile kilidi alıp HER kiracının çağrısını
    // BRANCH_CLOSED_REARM_MS boyunca bekletemez (#1294).
    if (isServer()) return globalThis.fetch(input, init)
    if (recovering) return hold()
    const res = await globalThis.fetch(input, init)
    if (await isBranchClosedResponse(res)) {
      const promise = hold()
      recover()
      return promise
    }
    return res
  }

  return { recover, fetch: guardedFetch, isRecovering: () => recovering }
}

/** Hata, kurtarma kilidinin yeniden kurulmasında bekleyen çağrıya verilen ret mi? */
export function isBranchClosedSessionError(err: unknown): boolean {
  return err instanceof Error && err.message === BRANCH_CLOSED_SESSION_MESSAGE
}

/** Kurtarma reddiyse kurtarma metni, değilse `fallback`; yabancı `err.message` sızmaz. */
export function branchFetchErrorMessage(err: unknown, fallback: string): string {
  return isBranchClosedSessionError(err) ? BRANCH_CLOSED_SESSION_MESSAGE : fallback
}

const defaultRecovery = createBranchClosedRecovery((url) => {
  if (typeof window !== "undefined") window.location.replace(url)
})

export const recoverFromBranchClosed = defaultRecovery.recover
export const branchFetch = defaultRecovery.fetch
