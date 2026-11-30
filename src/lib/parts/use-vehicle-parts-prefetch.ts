"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ensureVehiclePartsPrefetched } from "@/app/(app)/parts/actions"

/**
 * Güvenlik ağı: araç katalog-bağlı ama parça önbelleği boşsa arka planda doldurur
 * (Parça ekle formu ve birleşik composer ortak kullanır, #1148).
 *
 * Mount başına EN FAZLA bir kez çalışır (StrictMode çift-invoke'a karşı ref).
 * Prefetch ~20-40 sn sürebilir ve arama YALNIZ sorgu değişince çalışır; bu yüzden
 * `refreshSignal` ~3 sn'de bir artar — arama girdisi aynı sorguyu yeniden atar,
 * veri düştükçe sonuçlar kendiliğinden belirir. Sonuç gelince
 * (`handleResultsCount`) ya da ~40 sn üst sınırda durur.
 */
export function useVehiclePartsPrefetch(linked: boolean, vehicleId: string | undefined) {
  const [prefetching, setPrefetching] = useState(false)
  const [refreshSignal, setRefreshSignal] = useState(0)
  const startedRef = useRef(false)
  const pollRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined)

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current)
      pollRef.current = undefined
    }
    setPrefetching(false)
  }, [])

  useEffect(() => {
    if (!linked || !vehicleId || startedRef.current) return
    startedRef.current = true
    void ensureVehiclePartsPrefetched(vehicleId)
      .then((res) => {
        if (res.status !== "started") return
        setPrefetching(true)
        let ticks = 0
        pollRef.current = setInterval(() => {
          ticks += 1
          setRefreshSignal((n) => n + 1)
          if (ticks >= 13) stopPolling() // 13 × 3sn ≈ 40sn üst sınır
        }, 3000)
      })
      .catch(() => {})
    return () => stopPolling()
  }, [linked, vehicleId, stopPolling])

  const handleResultsCount = useCallback(
    (count: number) => {
      if (count > 0) stopPolling()
    },
    [stopPolling],
  )

  return { prefetching, refreshSignal, handleResultsCount }
}
