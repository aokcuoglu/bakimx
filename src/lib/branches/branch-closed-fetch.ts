import { BRANCH_CLOSED_CODE } from "@/lib/branches/branch-open"

/**
 * Bayat kapalı-şube oturumunda (#1282) API okuma rotaları 403 `branch_closed`
 * döner. İstemci fetch tüketicileri bunu genel bir hata gibi göstermez: tek bir
 * tam sayfa yüklemesiyle `/`'e gider ve (app) layout'unun kapalı şube kurtarması
 * (planClosedSessionRecovery) oturumu açık şubeye geçirir (#1292).
 *
 * Neden `/`: kayıt sayfaları kapalı şubeye aittir, olduğu yerde yenilemek aynı
 * 403'e düşerdi.
 *
 * Neden hiç çözülmeyen söz (never-settling): çağıran `.then`/`await` zincirine
 * hata ya da boş sonuç akıp bir hata/boş durum yanıp sönmesin; `use-order-sync`
 * içindeki `inFlightRef` de true kalır ve yoklama durur. Sayfa zaten
 * değiştiriliyor.
 */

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

const NEVER: Promise<never> = new Promise<never>(() => {})

export function createBranchClosedRecovery(navigate: (url: string) => void) {
  let recovering = false

  function recover(): boolean {
    if (recovering) return false
    recovering = true
    navigate("/")
    return true
  }

  async function guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (recovering) return NEVER
    const res = await globalThis.fetch(input, init)
    if (await isBranchClosedResponse(res)) {
      recover()
      return NEVER
    }
    return res
  }

  return { recover, fetch: guardedFetch, isRecovering: () => recovering }
}

const defaultRecovery = createBranchClosedRecovery((url) => {
  if (typeof window !== "undefined") window.location.replace(url)
})

export const recoverFromBranchClosed = defaultRecovery.recover
export const branchFetch = defaultRecovery.fetch
