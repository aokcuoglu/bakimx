"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  GETIRBAKIM_MIN_SEARCH_LEN,
  type GetirbakimProduct,
  type GetirbakimSearchInput,
} from "./types"
import { dropForeignFitment, sortGetirbakimByFit } from "./fitment"
import { branchFetch, isBranchClosedSessionError } from "@/lib/branches/branch-closed-fetch"

/**
 * `/api/catalog/getirbakim/*` ucunun İSTEMCİ tarafı (BAK-183).
 *
 * Kapı davranışı `bakimx-client.ts` ile AYNI ve aynı gerekçeyle: `getirbakimCatalog`
 * kapalı bir atölyede uç **403 + `feature_locked`** döner; bu bir HATA DEĞİL,
 * ürünün o atölyede yok olmasıdır. Çağıran hata göstermez, GetirBakım bölümünü
 * hiç render etmez, TecDoc + BakımX katalog akışı bozulmadan çalışmaya devam
 * eder. Kapalı kapı süreç boyunca hatırlanır — aksi hâlde her tuş vuruşunda
 * 403 alacak bir istek daha atılırdı.
 *
 * Ağ/sunucu hatası ya da sağlayıcıya ulaşılamaması `unavailable` olur: bölüm
 * gizlenmez, kısa bir "ulaşılamıyor" notu çıkar (#1155). HATIRLANMAZ: geçici
 * bir hatanın kaynağı oturum boyunca kapatmaması için.
 *
 * Kapalı-şube oturum reddi (`branchFetch` reddi, #1322) `session_closed` olur:
 * GetirBakım'a ulaşılamadığı yalanı söylenmez, yapışkan değildir; yüzey "ulaşılamıyor"
 * yerine kurtarma notunu (`BranchClosedSessionNote`) basar (#1345).
 */

export type GetirbakimFetchResult =
  | { status: "ok"; data: GetirbakimProduct[] }
  | { status: "locked" }
  /** Sağlayıcıya ulaşılamadı (gövde bayrağı, 403 dışı HTTP hatası, ağ hatası) — yapışkan DEĞİL (#1155). */
  | { status: "unavailable" }
  /** Oturum reddi (kapalı şube, #1322): sağlayıcı sorunu değil, yapışkan DEĞİL; "ulaşılamıyor" notu basılmaz. */
  | { status: "session_closed" }

let gateLocked = false

export function isGetirbakimGateLocked(): boolean {
  return gateLocked
}

/** Yalnız test içindir — modül düzeyindeki kapı belleğini sıfırlar. */
export function resetGetirbakimGateCache(): void {
  gateLocked = false
}

export function getirbakimSearchUrl(query: GetirbakimSearchInput): string {
  const qs = new URLSearchParams()
  if (query.oem) qs.set("oem", query.oem)
  else if (query.q) qs.set("q", query.q)
  if (query.limit != null) qs.set("limit", String(query.limit))
  if (query.vehicleTypeId != null) qs.set("vehicleTypeId", String(query.vehicleTypeId))
  return `/api/catalog/getirbakim/search?${qs.toString()}`
}

export async function fetchGetirbakimProducts(
  query: GetirbakimSearchInput,
): Promise<GetirbakimFetchResult> {
  if (gateLocked) return { status: "locked" }
  try {
    const res = await branchFetch(getirbakimSearchUrl(query))
    if (res.status === 403) {
      gateLocked = true
      return { status: "locked" }
    }
    if (!res.ok) return { status: "unavailable" }
    const body = (await res.json()) as Record<string, unknown>
    const data = body?.products
    if (!Array.isArray(data) || body.unavailable === true) return { status: "unavailable" }
    return { status: "ok", data: data as GetirbakimProduct[] }
  } catch (err) {
    return isBranchClosedSessionError(err) ? { status: "session_closed" } : { status: "unavailable" }
  }
}

/**
 * Arama sonucunun yüzey durumu (#1345). Saf: hook ve testler aynı eşlemeyi kullanır.
 * `sessionClosed`: kapalı-şube oturum reddi — "ulaşılamıyor" notu değil, kurtarma
 * metni + ana sayfa bağlantısı gösterilir.
 */
export function getirbakimSearchView(result: GetirbakimFetchResult): {
  products: GetirbakimProduct[]
  locked: boolean
  unavailable: boolean
  sessionClosed: boolean
} {
  return {
    products: result.status === "ok" ? result.data : [],
    locked: result.status === "locked",
    unavailable: result.status === "unavailable",
    sessionClosed: result.status === "session_closed",
  }
}

/**
 * GetirBakım araması — TecDoc/BakımX aramasıyla AYNI kalıp: eşik altı sorgu
 * sunucuya gitmez, sorgu 300 ms geciktirilir.
 *
 * `locked`: yalnız gerçek özellik kapısı (403) → bölüm hiç render EDİLMEMELİ.
 * `unavailable`: GetirBakım'a şu an ulaşılamadı → bölümde kısa not gösterilir.
 * `sessionClosed`: kapalı-şube oturum reddi → bölümde kurtarma notu gösterilir (#1345).
 */
export function useGetirbakimSearch(input: {
  enabled: boolean
  q?: string | null
  limit?: number | null
  vehicleTypeId?: number | null
}): {
  products: GetirbakimProduct[]
  locked: boolean
  searching: boolean
  unavailable: boolean
  sessionClosed: boolean
} {
  const { enabled, limit = null, vehicleTypeId = null } = input
  const q = (input.q ?? "").trim()
  const [products, setProducts] = useState<GetirbakimProduct[]>([])
  const [locked, setLocked] = useState(false)
  const [searching, setSearching] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [sessionClosed, setSessionClosed] = useState(false)
  // Etkin olmayan/eşik altı sorguda temizliği render'da değil effect'te yapmak
  // için son yayınlanan sorguyu takip ediyoruz (React Compiler render'da
  // setState yasaklıyor) — bakimx-client.ts ile aynı gerekçe.
  const lastQueryRef = useRef<string | null>(null)

  const requestKey = enabled && q.length >= GETIRBAKIM_MIN_SEARCH_LEN
    ? `${q}|${limit ?? ""}|${vehicleTypeId ?? ""}`
    : null

  useEffect(() => {
    if (requestKey == null) {
      if (lastQueryRef.current !== null) {
        lastQueryRef.current = null
        setProducts([])
        setSearching(false)
        setUnavailable(false)
        setSessionClosed(false)
      }
      return
    }
    lastQueryRef.current = requestKey
    let active = true
    const timer = setTimeout(() => {
      // Spinner debounce'tan SONRA açılır: her tuş vuruşunda yanıp sönmesin.
      setSearching(true)
      void fetchGetirbakimProducts({ q, limit, vehicleTypeId }).then((result) => {
        if (!active) return
        const view = getirbakimSearchView(result)
        setProducts(view.products)
        setLocked(view.locked)
        setUnavailable(view.unavailable)
        setSessionClosed(view.sessionClosed)
        setSearching(false)
      })
    }, 300)
    return () => {
      active = false
      clearTimeout(timer)
    }
    // q/limit değerleri requestKey içinde kodlu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey])

  // Başka aracın uyum iddiası bu araca taşınmaz; uyanlar önce (#755) — sunucu
  // 1.3 öncesi sıralamasa da yüzey aynı sırayı görür.
  const safeProducts = useMemo(
    () => sortGetirbakimByFit(products.map((product) => dropForeignFitment(product, vehicleTypeId))),
    [products, vehicleTypeId],
  )
  return { products: safeProducts, locked, searching, unavailable, sessionClosed }
}
