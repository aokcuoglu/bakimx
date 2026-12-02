"use client"

import { useState, type ReactNode } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Loader2, ScanLine, TriangleAlert } from "lucide-react"
import { VinCandidateList, VinLockedNotice } from "@/components/vehicles/vin-resolve"
import { linkVehicleCatalogAction } from "@/app/(app)/vehicles/actions"
import { isValidVin, type VinCandidate, type VinResolution } from "@/lib/vin/types"
import { AddonLockedNote } from "@/components/billing/addon-gate"
import { useAddonAccess } from "@/components/billing/addon-access"
import { isPlanTier, type PlanTier } from "@/lib/plan"
import type { PickerVehicle } from "./tecdoc-part-picker"
import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"

/** Minimal uyarı kartının varsayılan metni (#1099). */
const UNLINKED_MESSAGE = "Araç kataloğa bağlı değil — araca özel parça araması sınırlı."

/**
 * Katalogsuz araç için tek satırlık uyarı kartı (#1099). Telefonda Parça ekle
 * alt sayfasında arama kutusunun üstünde iki paragraflık açıklama ekranın
 * yarısını yiyordu; kart kısa metin + sağda küçük bir eylemden ibaret.
 * Renk sınıfları aynı dizgede: tonlu zeminde ikincil metin `-strong` tonu
 * (theme-tokens kapısı eşleşmeyi yalnız aynı literal'de görür).
 */
export function CatalogUnlinkedCard({
  message = UNLINKED_MESSAGE,
  action,
}: {
  message?: string
  action?: ReactNode
}) {
  return (
    <div
      role="note"
      className="flex items-center gap-2 rounded-md bg-warning/10 px-3 py-2 text-xs text-muted-foreground-strong"
    >
      <TriangleAlert className="size-4 shrink-0 text-warning-strong" aria-hidden="true" />
      <p className="min-w-0 flex-1">{message}</p>
      {action}
    </div>
  )
}

/**
 * Shown on the Parça sekmesi when the vehicle has no catalogVehicleTypeId yet.
 * "VIN'den bağla" resolves the VIN against the local catalog and writes the
 * chosen engine variant back to the vehicle — no detour to the edit form. A
 * confident match links straight away; several variants surface a tappable
 * list; router.refresh() re-runs the page so the picker flips to the catalog.
 */
export function VinLinkPrompt({
  vehicle,
  variant = "full",
  message,
}: {
  vehicle: PickerVehicle
  /**
   * `"full"`: açıklama + düğme + düzenleme bağlantısı (katalog seçici modalı).
   * `"card"`: tek satırlık minimal uyarı kartı (#1099) — Parça ekle composer'ı.
   */
  variant?: "full" | "card"
  /** Yalnız `"card"`: kart metni. */
  message?: string
}) {
  const router = useRouter()
  const access = useAddonAccess()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [locked, setLocked] = useState(false)
  const [lockedTier, setLockedTier] = useState<PlanTier>("lite")
  const [candidates, setCandidates] = useState<VinCandidate[]>([])

  const hasVin = isValidVin(vehicle.vin ?? "")

  async function link(c: { vehicleTypeId: number; brandId: number; modelId: number }) {
    setLoading(true)
    setError("")
    const res = await linkVehicleCatalogAction(vehicle.id, {
      catalogVehicleTypeId: c.vehicleTypeId,
      catalogBrandId: c.brandId,
      catalogModelId: c.modelId,
    })
    if (res.error) {
      setError(res.error)
      setLoading(false)
      return
    }
    // Server data now carries catalogVehicleTypeId → the picker re-renders with
    // the "Araca Uygun Parçalar" button. Stay loading through the refresh.
    router.refresh()
  }

  async function resolve() {
    const vin = vehicle.vin ?? ""
    if (!isValidVin(vin)) return
    setLoading(true)
    setError("")
    setNotice("")
    setLocked(false)
    setCandidates([])
    try {
      const res = await branchFetch("/api/vin/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vin,
          hints: {
            engineDisplacement: vehicle.engineDisplacement || undefined,
            enginePower: vehicle.enginePower || undefined,
            fuelType: vehicle.fuelType || undefined,
            firstRegistrationDate: vehicle.firstRegistrationDate || undefined,
            modelYear: vehicle.modelYear ?? undefined,
          },
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 403 && data.code === "feature_locked") {
          setLocked(true)
          setLockedTier(isPlanTier(data.currentTier) ? data.currentTier : "lite")
        }
        else setError(data.error || "Şase sorgulanamadı.")
        setLoading(false)
        return
      }
      const result = data as VinResolution
      if (result.status === "not_found") {
        setNotice("Şase numarası katalogda bulunamadı — Araç düzenle sayfasından marka/model seçin.")
        setLoading(false)
        return
      }
      const auto =
        result.status === "resolved" && result.autoSelected != null
          ? result.candidates.find((c) => c.vehicleTypeId === result.autoSelected)
          : undefined
      if (auto) {
        // Confident single match — link() keeps loading=true through the refresh.
        await link({ vehicleTypeId: auto.vehicleTypeId, brandId: auto.brandId, modelId: auto.modelId })
        return
      }
      if (result.candidates.length > 0) {
        setCandidates(result.candidates)
        setLoading(false)
        return
      }
      // Brand/model matched but the catalog carries no engine variant for that
      // model → nothing to link parts to (there is no manual variant picker).
      setNotice("Marka/model tanındı ama katalogda bu modele ait motor varyantı bulunamadı.")
      setLoading(false)
    } catch (err) {
      setError(branchFetchErrorMessage(err, "Şase sorgulama sırasında bir hata oluştu. Lütfen tekrar deneyin."))
      setLoading(false)
    }
  }

  // Ek özellik kapalıysa "Şaseden bağla" hiç çizilmez (403'e giden düğme yok);
  // yönetici rolü kilit notunu görür, saha rolü hiçbir şey görmez (araç düzenleme
  // sayfasını da açamaz).
  // Yetkiyi yine /api/vin/resolve verir — bu yalnız görünürlüktür (#853).
  const canLookup = access.has("vinLookup")

  const results = (
    <>
      {notice && <p className="text-xs text-muted-foreground">{notice}</p>}
      {error && <p className="text-xs text-destructive-strong">{error}</p>}
      {locked && <VinLockedNotice currentTier={lockedTier} />}
      {candidates.length > 0 && (
        <VinCandidateList
          candidates={candidates}
          selectedId={null}
          onSelect={(c) => link({ vehicleTypeId: c.vehicleTypeId, brandId: c.brandId, modelId: c.modelId })}
          onDismiss={() => setCandidates([])}
        />
      )}
    </>
  )

  if (variant === "card") {
    // Ek özellik yoksa kart yine durur (bilgi), yalnız eylem çizilmez; yönetici
    // kilit notunu kartın altında görür.
    const action = !canLookup ? null : hasVin ? (
      <Button type="button" size="sm" variant="outline" disabled={loading} onClick={resolve} className="shrink-0 gap-1.5">
        {loading ? <Loader2 className="size-3.5 animate-spin" /> : <ScanLine className="size-3.5" />}
        Şaseden bağla
      </Button>
    ) : (
      // Geçerli şase yok: bağlama düğmesi yerine şasenin girileceği yer.
      <Button asChild size="sm" variant="outline" className="shrink-0">
        <Link href={`/vehicles/${vehicle.id}/edit`}>Şase gir</Link>
      </Button>
    )
    return (
      <div className="space-y-2">
        <CatalogUnlinkedCard message={message} action={action} />
        {!canLookup && access.showUpsell && <AddonLockedNote feature="vinLookup" />}
        {canLookup && results}
      </div>
    )
  }

  if (!canLookup) {
    return access.showUpsell ? <AddonLockedNote feature="vinLookup" /> : null
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Araç henüz kataloğa bağlı değil. Şase numarasından araca uygun parçaları getirmek için{" "}
        <span className="font-medium text-foreground">Şaseden bağla</span>&apos;ya basın
        {hasVin ? "." : " — önce Araç düzenle sayfasından geçerli bir şase numarası girin."}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button type="button" size="sm" variant="outline" disabled={!hasVin || loading} onClick={resolve} className="gap-1.5">
          {loading ? <Loader2 className="size-3.5 animate-spin" /> : <ScanLine className="size-3.5" />}
          Şaseden bağla
        </Button>
        <Link
          href={`/vehicles/${vehicle.id}/edit`}
          className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          Araç bilgilerini düzenle
        </Link>
      </div>
      {results}
    </div>
  )
}
