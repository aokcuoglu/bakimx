"use client"

import { useEffect, useState } from "react"
import { fetchBakimxProducts } from "@/lib/parts/bakimx-client"
import type { StockPartLite } from "@/lib/parts/suggestions"
import type { ArticleSearchResult } from "@/lib/tecdoc/catalog"
import type { BakimxProductSummary } from "@/lib/parts/bakimx-catalog"
import {
  findPartNumberMatches,
  PURCHASE_MATCH_MIN_LEN,
  type PurchaseMatch,
} from "@/lib/parts/purchase-match"
import { branchFetch, isBranchClosedSessionError } from "@/lib/branches/branch-closed-fetch"

/**
 * Yazılan parça numarasını üç kaynakta birden arar ve BİREBİR eşleşenleri döner
 * (BAK-84). Kaynaklar, "Yeni Parça Talebi" kutusundaki arama ile AYNI uçlar:
 * araç şase bazlı TecDoc kataloğu, BakımX ürün kataloğu ve atölye stok kartları.
 *
 * Uçların hepsi best-effort: hata/kapalı kapı sessizce boş listeye düşer (tek
 * istisna kapalı şube oturum reddi: `sessionClosed`, #1381) — dış
 * alım kaydı her koşulda elle tamamlanabilmeli, uyarı bir kolaylıktır, kapı değil
 * (bkz. bakimx-client.ts kapı davranışı).
 */
export function usePartNumberMatch(input: {
  /** Kullanıcının yazdığı/OCR'den seçtiği parça numarası. */
  partNo: string
  /** Aracın TecDoc tipi; null ise araç kataloğu hiç sorgulanmaz. */
  vehicleTypeId: number | null
  /** Katalog bağı zaten kurulmuşsa (parça listeden seçildi) sorgu atılmaz. */
  enabled: boolean
}): { matches: PurchaseMatch[]; searching: boolean; sessionClosed: boolean } {
  const { vehicleTypeId, enabled } = input
  const partNo = input.partNo.trim()
  const [matches, setMatches] = useState<PurchaseMatch[]>([])
  const [searching, setSearching] = useState(false)
  const [sessionClosed, setSessionClosed] = useState(false)

  const active = enabled && partNo.length >= PURCHASE_MATCH_MIN_LEN
  // Etkin olmayan girdide effect'in temizleme dalı çalışsın diye anahtar null olur.
  const requestKey = active ? `${partNo}|${vehicleTypeId ?? ""}` : null

  useEffect(() => {
    if (requestKey == null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMatches([])
      setSearching(false)
      setSessionClosed(false)
      return
    }
    let alive = true
    // Arama kutularıyla aynı 300 ms debounce — her tuş vuruşunda üç uç çağrılmasın.
    const timer = setTimeout(async () => {
      setSearching(true)
      const sources = await fetchPartNumberSources(partNo, vehicleTypeId)
      if (!alive) return
      setMatches(
        findPartNumberMatches(partNo, {
          articles: sources.articles,
          bakimxProducts: sources.bakimxProducts,
          stockParts: sources.stockParts,
        }),
      )
      setSessionClosed(sources.sessionClosed)
      setSearching(false)
    }, 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // partNo/vehicleTypeId değerleri requestKey içinde kodlu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey])

  return { matches, searching, sessionClosed }
}

export interface PartNumberSources {
  articles: ArticleSearchResult[]
  stockParts: StockPartLite[]
  bakimxProducts: BakimxProductSummary[]
  /** Uçlardan biri kapalı şube oturum reddi gördü (#1381). */
  sessionClosed: boolean
}

/** Üç kaynağı paralel sorgular; hata sessizce boş listedir, kapalı oturum bayrakla bildirilir. */
export async function fetchPartNumberSources(
  partNo: string,
  vehicleTypeId: number | null,
): Promise<PartNumberSources> {
  const [articles, stockParts, bakimx] = await Promise.all([
    fetchArticles(vehicleTypeId, partNo),
    fetchStockParts(partNo),
    fetchBakimxProducts({ q: partNo, limit: 10, vehicleTypeId }),
  ])
  return {
    articles: articles.data,
    stockParts: stockParts.data,
    bakimxProducts: bakimx.status === "ok" ? bakimx.data : [],
    sessionClosed: articles.sessionClosed || stockParts.sessionClosed || bakimx.status === "session_closed",
  }
}

interface SourceResult<T> {
  data: T[]
  sessionClosed: boolean
}

async function fetchArticles(vehicleTypeId: number | null, q: string): Promise<SourceResult<ArticleSearchResult>> {
  if (vehicleTypeId == null) return { data: [], sessionClosed: false }
  try {
    const res = await branchFetch(
      `/api/tecdoc/articles/search?vehicleId=${vehicleTypeId}&q=${encodeURIComponent(q)}`,
    )
    if (!res.ok) return { data: [], sessionClosed: false }
    const data = await res.json()
    return { data: Array.isArray(data.articles) ? data.articles : [], sessionClosed: false }
  } catch (err) {
    return { data: [], sessionClosed: isBranchClosedSessionError(err) }
  }
}

async function fetchStockParts(q: string): Promise<SourceResult<StockPartLite>> {
  try {
    const res = await branchFetch(`/api/parts/search?q=${encodeURIComponent(q)}`)
    if (!res.ok) return { data: [], sessionClosed: false }
    const data = await res.json()
    return { data: Array.isArray(data.parts) ? data.parts : [], sessionClosed: false }
  } catch (err) {
    return { data: [], sessionClosed: isBranchClosedSessionError(err) }
  }
}
