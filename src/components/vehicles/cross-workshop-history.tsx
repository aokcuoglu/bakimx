"use client"

import { useEffect, useState, type ReactNode } from "react"
import { AlertTriangle, Building2, Lock, ScanLine, ShieldCheck, Wrench } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import {
  DetailBlock,
  DetailField,
  DetailItem,
  DetailPanel,
  DetailPill,
} from "@/components/shared/detail-surface"
import { StatusBadge } from "@/components/shared/status-badge"
import { formatDate } from "@/lib/utils-client"
import {
  arrivalReasonLabel,
  vehicleTypeLabel,
  fuelTypeLabel,
  DAMAGE_TYPES,
  DAMAGE_SEVERITY,
} from "@/lib/constants"
import { AddonLockedNote } from "@/components/billing/addon-gate"
import { useAddonAccess } from "@/components/billing/addon-access"
import { lockedHistoryHint } from "@/lib/vehicle-history/locked-copy"
import type { CrossWorkshopHistory } from "@/lib/vehicle-history/types"
import { branchFetch } from "@/lib/branches/branch-closed-fetch"
import { useDebouncedValue } from "@/hooks/use-debounced-value"

/**
 * Aracın BAŞKA servislerdeki geçmişi (BAK-77).
 *
 * İki hâli vardır ve fark bilerek görünürdür:
 *   • **Kilitli** — araç başka serviste kayıtlı ama bu atölye ruhsatı okutmadı.
 *     Sayaçlar ve marka/model görünür, kişisel alanlar `***`. Kullanıcıya kilidi
 *     nasıl açacağı tek cümleyle söylenir.
 *   • **Açık** — ruhsat okutuldu ya da atölyenin bu araç için kendi kaydı var.
 *
 * HİÇBİR hâlde tutar/fiyat gösterilmez; veri katmanı zaten taşımaz.
 */
export function CrossWorkshopHistoryCard({
  history,
  /**
   * Araç detay sayfasında iş emirleri, kendi kayıtlarıyla BİRLİKTE tek bir
   * "İş Emri Geçmişi" listesinde gösterilir; orada tekrar basılmasınlar diye
   * kapatılabilir.
   */
  showOrders = true,
  /**
   * Sihirbaz gömülü görünümü: sihirbazın kendi kartının içinde beyaz-üstü-beyaz
   * kaybolmaz (soluk iç yüzey + ince kenar) ve başlık sihirbaz başlığından büyük olmaz.
   */
  embedded = false,
}: {
  history: CrossWorkshopHistory
  showOrders?: boolean
  embedded?: boolean
}) {
  const access = useAddonAccess()
  if (history.workshopCount === 0) return null

  const { locked } = history
  const ocrEnabled = access.has("ocrIntake")
  const hint = lockedHistoryHint(ocrEnabled)

  return (
    <DetailPanel
      bare={embedded}
      compactTitle={embedded}
      title="Diğer Servislerdeki Geçmiş"
      count={history.orderCount}
      aside={
        <DetailPill tone={locked ? "warning" : "success"}>
          {locked ? <Lock aria-hidden className="size-3" /> : <ShieldCheck aria-hidden className="size-3" />}
          {locked ? "KVKK maskeli" : "Erişim açık"}
        </DetailPill>
      }
    >
      <EmbeddedBody embedded={embedded}>
      <DetailField label="Servis">{history.workshopCount}</DetailField>
      <DetailField label="Araç Kabul">{history.orderCount}</DetailField>
      <DetailField label="Son İşlem">
        {history.lastServicedAt ? formatDate(history.lastServicedAt) : "—"}
      </DetailField>

      {locked ? (
        <DetailBlock className="space-y-3">
          <Alert variant="warning">
            <ScanLine className="size-4" />
            <AlertDescription>
              Bu araç {history.workshopCount} başka serviste kayıtlı. Sahip ve geçmiş bilgileri
              KVKK gereği maskelidir — <strong>{hint.action}</strong>
              {hint.tail}
            </AlertDescription>
          </Alert>
          {/* Alert'in dışında: not düz yüzeyde okunur (tinted zeminde kontrast düşer). */}
          {!ocrEnabled && access.showUpsell && <AddonLockedNote feature="ocrIntake" />}
        </DetailBlock>
      ) : (
        <DetailBlock>
          <p className="text-sm text-muted-foreground">
            {history.accessReason === "registration_scan"
              ? "Ruhsat bu serviste okutulduğu için geçmiş açık."
              : "Bu aracı daha önce servis ettiğiniz için geçmiş açık."}{" "}
            Diğer servislerin fiyatlandırması hiçbir koşulda paylaşılmaz.
          </p>
        </DetailBlock>
      )}

      {history.owner ? (
        <>
          <DetailField label="Kayıtlı Sahip">{history.owner.name}</DetailField>
          {[history.owner.phone, history.owner.email, history.owner.city].filter(Boolean).length > 0 ? (
            <DetailField label="İletişim" stack>
              {[history.owner.phone, history.owner.email, history.owner.city].filter(Boolean).join(" · ")}
            </DetailField>
          ) : null}
        </>
      ) : null}

      {history.vehicle ? (
        <>
          <DetailField label="Marka">{history.vehicle.brand || "—"}</DetailField>
          <DetailField label="Model">{history.vehicle.model || "—"}</DetailField>
          <DetailField label="Araç Tipi">{vehicleTypeLabel(history.vehicle.vehicleType) || "—"}</DetailField>
          <DetailField label="Model Yılı">
            {history.vehicle.modelYear ? String(history.vehicle.modelYear) : "—"}
          </DetailField>
          <DetailField label="Renk">{history.vehicle.color || "—"}</DetailField>
          <DetailField label="Yakıt">{fuelTypeLabel(history.vehicle.fuelType) || "—"}</DetailField>
          <DetailField label="Şase No">
            <span className="font-mono">{history.vehicle.vin || "—"}</span>
          </DetailField>
          <DetailField label="Motor No">
            <span className="font-mono">{history.vehicle.engineNo || "—"}</span>
          </DetailField>
          <DetailField label="Son Bilinen KM">
            {history.vehicle.lastKnownMileage
              ? `${history.vehicle.lastKnownMileage.toLocaleString("tr-TR")} km`
              : "—"}
          </DetailField>
        </>
      ) : null}

      {showOrders && history.orders.length > 0 ? (
        <>
          <DetailBlock>
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Wrench aria-hidden className="size-3" />
              Araç Kabul Geçmişi
            </p>
          </DetailBlock>
          {history.orders.map((o) => (
            <DetailItem
              key={o.key}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  <WorkshopChip name={o.workshopName} city={o.workshopCity} />
                  <StatusBadge status={o.status} />
                </span>
              }
              sub={[
                o.complaint,
                o.arrivalReason ? arrivalReasonLabel(o.arrivalReason) : null,
                o.mileage ? `${o.mileage.toLocaleString("tr-TR")} km` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              meta={
                o.itemLabels.length > 0 ? (
                  <>
                    <span className="block">{formatDate(o.servicedAt)}</span>
                    <span className="block">Parçalar: {o.itemLabels.join(", ")}</span>
                  </>
                ) : (
                  formatDate(o.servicedAt)
                )
              }
            />
          ))}
        </>
      ) : null}

      {history.damageMarks.length > 0 ? (
        <>
          <DetailBlock>
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <AlertTriangle aria-hidden className="size-3" />
              Diğer Servislerde Kaydedilen Hasarlar ({history.damageMarks.length})
            </p>
          </DetailBlock>
          {history.damageMarks.map((dm) => {
            const dt = DAMAGE_TYPES[dm.damageType as keyof typeof DAMAGE_TYPES]
            const sev = DAMAGE_SEVERITY[dm.severity as keyof typeof DAMAGE_SEVERITY]
            return (
              <DetailItem
                key={dm.key}
                title={dm.zone}
                sub={`${dt?.label || dm.damageType} · ${sev?.label || dm.severity}`}
                meta={`${formatDate(dm.markedAt)} · ${dm.workshopName}`}
              />
            )
          })}
        </>
      ) : null}
      </EmbeddedBody>
    </DetailPanel>
  )
}

/** Gömülü görünümde panel `bare`dir; içeriği soluk, kenarlı iç yüzey çizer. */
function EmbeddedBody({ embedded, children }: { embedded: boolean; children: ReactNode }) {
  if (!embedded) return <>{children}</>
  return <div className="overflow-hidden rounded-md border border-border bg-muted/40">{children}</div>
}

/**
 * Aracın hangi serviste işlem gördüğünü gösteren künye çipi. Kilitli hâlde ad
 * `***` gelir; çip yine basılır ki "başka bir servis" olduğu belli olsun.
 */
export function WorkshopChip({ name, city }: { name: string; city?: string | null }) {
  return (
    <DetailPill tone="neutral">
      <Building2 aria-hidden className="size-3 shrink-0" />
      {/* Uzun servis adı satırı taşırmasın; tam ad DOM metninde durur (ekran okuyucu tamamını okur). */}
      <span className="block max-w-[16rem] truncate">
        {name}
        {city ? ` · ${city}` : null}
      </span>
    </DetailPill>
  )
}

/**
 * İstemci tarafı yükleyici — henüz kaydedilmemiş bir plaka için (sihirbazın araç
 * adımı) ya da mevcut bir araç için geçmişi çeker. Sunucu bileşeninden veri
 * geçirilebilen yerlerde `CrossWorkshopHistoryCard` doğrudan kullanılır.
 */
/** Plaka yazılırken geçmiş sorgusunun beklemesi (#1382 öncesi satır içi 400 ms). */
const HISTORY_LOOKUP_DEBOUNCE_MS = 400

export function CrossWorkshopHistoryLoader({
  plate,
  vehicleId,
  /** Değiştiğinde yeniden çeker — ruhsat okutulduktan sonra kilidi tazelemek için. */
  refreshKey,
}: {
  plate?: string
  vehicleId?: string
  refreshKey?: string | number
}) {
  const [history, setHistory] = useState<CrossWorkshopHistory | null>(null)
  const query = vehicleId
    ? `vehicleId=${encodeURIComponent(vehicleId)}`
    : plate
      ? `plate=${encodeURIComponent(plate)}`
      : ""
  // Sihirbazda plaka harf harf yazılıyor; her tuşta sorgu atmamak için anahtarı beklet.
  // `refreshKey` anahtarın parçası: ruhsat okutulunca kilit yeniden çekilir.
  const lookupKey = query ? `${query}|${refreshKey ?? ""}` : ""
  const debouncedKey = useDebouncedValue(lookupKey, HISTORY_LOOKUP_DEBOUNCE_MS)

  useEffect(() => {
    if (!query) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHistory(null)
      return
    }
    if (debouncedKey !== lookupKey) return
    const controller = new AbortController()
    branchFetch(`/api/vehicle-history?${query}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((d: CrossWorkshopHistory & { error?: string }) => {
        if (controller.signal.aborted || d?.error) return
        setHistory(d)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [query, lookupKey, debouncedKey])

  if (!history || history.workshopCount === 0) return null
  return <CrossWorkshopHistoryCard history={history} embedded />
}
