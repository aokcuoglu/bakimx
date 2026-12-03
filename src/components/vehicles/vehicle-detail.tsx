"use client"

import { useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Plus, Pencil, Wrench, ScrollText } from "lucide-react"
import { DetailHeader, type DetailHeaderAction } from "@/components/shared/detail-header"
import {
  DetailBlock,
  DetailEmpty,
  DetailField,
  DetailItem,
  DetailPanel,
  DetailPanelLink,
  DetailPill,
} from "@/components/shared/detail-surface"
import { StatusBadge, PaymentBadge } from "@/components/shared/status-badge"
import { ReminderStatusBadge, ReminderTypeBadge } from "@/components/reminders/reminder-status-badge"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog"
import { formatMileage, formatTRY } from "@/lib/format"
import { formatDate, formatDateTime } from "@/lib/utils-client"
import {
  DAMAGE_TYPES,
  DAMAGE_SEVERITY,
  arrivalReasonLabel,
  vehicleTypeLabel,
  fuelTypeLabel,
  transmissionLabel,
} from "@/lib/constants"
import type { ReminderRow } from "@/lib/reminders/queries"
import { VehiclePhotoGrid } from "@/components/vehicles/vehicle-photo-history"
import {
  CrossWorkshopHistoryCard,
  WorkshopChip,
} from "@/components/vehicles/cross-workshop-history"
import type { CrossWorkshopHistory } from "@/lib/vehicle-history/types"
import { newIntakeHref } from "@/lib/intake/entry-links"

type VehicleData = {
  id: string
  plate: string
  brand: string
  model: string
  vehicleType: string | null
  modelYear: number | null
  mileage: number | null
  vin: string | null
  vinConfirmed: boolean
  color: string | null
  engineNo: string | null
  fuelType: string | null
  transmission: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
  reminders: ReminderRow[]
  customer: {
    id: string
    type: string
    firstName: string | null
    lastName: string | null
    fullName: string | null
    companyName: string | null
    phone: string
    email: string | null
    city: string | null
  }
  intakes: Array<{
    id: string
    status: string
    mileageAtIntake: number | null
    fuelLevelAtIntake: number | null
    customerComplaint: string
    internalNote: string | null
    createdAt: string
    approvedAt: string | null
    order: {
      id: string
      workOrderNo: string | null
      status: string
      paymentStatus: string
      estimatedDeliveryAt: string | null
      createdAt: string
      grandTotal: number
      changedPartLabels: string[]
    } | null
    damageMarks: Array<{
      id: string
      zone: string
      damageType: string
      severity: string
      note: string | null
      createdAt: string
    }>
    photos: Array<{
      id: string
      type: string
      label: string
      fileUrl: string | null
      createdAt: string
    }>
  }>
}

function customerDisplayName(c: VehicleData["customer"]) {
  if (c.type === "corporate") return c.companyName || "Kurumsal Müşteri"
  return c.fullName || [c.firstName, c.lastName].filter(Boolean).join(" ") || "Müşteri"
}

type VehicleIntake = VehicleData["intakes"][number]
type OwnWorkOrderIntake = VehicleIntake & { order: NonNullable<VehicleIntake["order"]> }

export function VehicleDetail({
  vehicle: v,
  workshopName,
  crossWorkshop,
}: {
  vehicle: VehicleData
  /** Kendi iş emirlerinin künye çipinde basılan atölye adı. */
  workshopName: string
  /** Aracın başka servislerdeki geçmişi (BAK-77). */
  crossWorkshop: CrossWorkshopHistory
}) {
  const router = useRouter()
  const [confirmVinOpen, setConfirmVinOpen] = useState(false)
  const [confirmingVin, setConfirmingVin] = useState(false)

  async function handleConfirmVin() {
    setConfirmingVin(true)
    const { confirmVehicleVinAction } = await import("@/app/(app)/vehicles/actions")
    const res = await confirmVehicleVinAction(v.id)
    if (res?.error) {
      toast.error(res.error)
      setConfirmingVin(false)
      return
    }
    toast.success("Şase numarası teyit edildi")
    setConfirmVinOpen(false)
    setConfirmingVin(false)
    router.refresh()
  }

  // Tek birincil eylem + ⋯ (#1365).
  const headerActions: DetailHeaderAction[] = [
    {
      key: "new-intake",
      label: "Yeni Araç Kabul",
      tone: "primary",
      icon: Wrench,
      href: newIntakeHref({ vehicleId: v.id, back: `/vehicles/${v.id}` }),
    },
    { key: "edit", label: "Düzenle", tone: "secondary", icon: Pencil, href: `/vehicles/${v.id}/edit` },
    { key: "passport", label: "Pasaport", tone: "secondary", icon: ScrollText, href: `/vehicles/${v.id}/passport` },
  ]

  const workOrders = v.intakes.filter((i): i is OwnWorkOrderIntake => i.order !== null)
  const openOrderCount = workOrders.filter((i) => !["delivered", "cancelled"].includes(i.order.status)).length

  const allDamageMarks = v.intakes.flatMap((i) =>
    i.damageMarks.map((dm) => ({ ...dm, orderId: i.order?.id ?? null, intakeDate: i.createdAt }))
  )
  const allPhotos = v.intakes.flatMap((i) =>
    i.photos.map((p) => ({ ...p, orderId: i.order?.id ?? null }))
  )

  return (
    <div className="space-y-5 sm:space-y-6">
      <DetailHeader
        surface="card"
        plate={v.plate}
        title={`${v.brand} ${v.model}`}
        titleAs="h2"
        subline={[
          v.modelYear ? String(v.modelYear) : null,
          v.mileage ? formatMileage(v.mileage) : null,
          customerDisplayName(v.customer),
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={headerActions}
      />

      <div className="grid grid-cols-1 gap-7 lg:grid-cols-3 lg:gap-x-6">
        <div className="flex min-w-0 flex-col gap-7 lg:col-span-2">
          <DetailPanel title="Araç Özeti">
            <DetailField label="Araç">{[v.brand, v.model].filter(Boolean).join(" ") || "—"}</DetailField>
            <DetailField label="Kilometre">{v.mileage ? `${v.mileage.toLocaleString("tr-TR")} km` : "—"}</DetailField>
            <DetailField label="Model yılı">{v.modelYear ? String(v.modelYear) : "—"}</DetailField>
            <DetailField label="Tip">{vehicleTypeLabel(v.vehicleType) || "—"}</DetailField>
            <DetailField label="Renk">{v.color || "—"}</DetailField>
            <DetailField label="Yakıt">{fuelTypeLabel(v.fuelType) || "—"}</DetailField>
            <DetailField label="Şanzıman">{transmissionLabel(v.transmission) || "—"}</DetailField>
            <DetailField label="Şase No">
              <span className="font-mono">{v.vin || "—"}</span>
            </DetailField>
            {v.vin ? (
              <DetailField label="Şase teyidi">
                <span className="inline-flex flex-wrap items-center justify-end gap-2">
                  <DetailPill tone={v.vinConfirmed ? "success" : "warning"}>
                    {v.vinConfirmed ? "Teyit edildi" : "Teyit bekliyor"}
                  </DetailPill>
                  {!v.vinConfirmed ? (
                    <Button variant="outline" size="sm" onClick={() => setConfirmVinOpen(true)}>
                      Teyit Et
                    </Button>
                  ) : null}
                </span>
              </DetailField>
            ) : null}
            <DetailField label="Motor No">
              <span className="font-mono">{v.engineNo || "—"}</span>
            </DetailField>
            <DetailField label="Kayıt">{formatDate(v.createdAt)}</DetailField>
            <DetailField label="Güncelleme">{formatDateTime(v.updatedAt)}</DetailField>
          </DetailPanel>

          <DetailPanel title="Müşteri">
            <DetailItem
              href={`/customers/${v.customer.id}`}
              title={customerDisplayName(v.customer)}
              sub={v.customer.email || undefined}
            />
            <DetailField label="Telefon">
              <Button asChild variant="link" size="inline">
                <a href={`tel:${v.customer.phone}`}>{v.customer.phone}</a>
              </Button>
            </DetailField>
          </DetailPanel>

          <DetailPanel
            title="Araç Kabul Geçmişi"
            count={workOrders.length + crossWorkshop.orders.length}
            aside={
              <DetailPanelLink href={newIntakeHref({ vehicleId: v.id, back: `/vehicles/${v.id}` })} icon={Plus}>
                Yeni Araç Kabul
              </DetailPanelLink>
            }
          >
            <Tabs defaultValue="own">
              <TabsList variant="line" size="control" className="grid w-full grid-cols-2 border-b border-(--dash-sep)">
                <TabsTrigger value="own">Kendi ({workOrders.length})</TabsTrigger>
                <TabsTrigger value="other">Başkası ({crossWorkshop.orders.length})</TabsTrigger>
              </TabsList>
              <TabsContent value="own">
                {workOrders.length === 0 ? (
                  <DetailEmpty>Bu araç için kendi araç kabulünüz bulunmuyor.</DetailEmpty>
                ) : (
                  workOrders.map((intake) => (
                    <OwnWorkOrderRow key={intake.order.id} intake={intake} workshopName={workshopName} />
                  ))
                )}
              </TabsContent>
              <TabsContent value="other">
                {crossWorkshop.orders.length === 0 ? (
                  <DetailEmpty>Teslim edilmiş başka servis kaydı bulunmuyor.</DetailEmpty>
                ) : (
                  <>
                    {crossWorkshop.orders.map((order) => (
                      <OtherWorkOrderRow key={order.key} order={order} />
                    ))}
                    {/* Satır ayracıyla aynı çizgi: not listenin son satırı gibi okunur. */}
                    <DetailBlock className="border-t border-(--dash-sep)">
                      <p className="text-sm text-muted-foreground">Diğer servislerin fiyat bilgisi paylaşılmaz.</p>
                    </DetailBlock>
                  </>
                )}
              </TabsContent>
            </Tabs>
          </DetailPanel>

          <CrossWorkshopHistoryCard history={crossWorkshop} showOrders={false} />

          <DetailPanel
            title="Bakım Hatırlatmaları"
            count={v.reminders.length}
            aside={
              <DetailPanelLink href={`/reminders/new?customerId=${v.customer.id}&vehicleId=${v.id}`} icon={Plus}>
                Yeni Hatırlatma
              </DetailPanelLink>
            }
          >
            {v.reminders.length === 0 ? (
              <DetailEmpty>Bu araç için bakım hatırlatması bulunmuyor.</DetailEmpty>
            ) : (
              v.reminders.map((r) => (
                <DetailItem
                  key={r.id}
                  href={`/reminders/${r.id}`}
                  title={r.title}
                  sub={
                    <span className="mt-1 flex flex-wrap items-center gap-2">
                      <ReminderStatusBadge status={r.status} />
                      <ReminderTypeBadge type={r.type} />
                    </span>
                  }
                  meta={[
                    r.dueDate ? formatDate(r.dueDate) : null,
                    r.dueMileage ? `${r.dueMileage.toLocaleString("tr-TR")} km` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                />
              ))
            )}
          </DetailPanel>

          <DetailPanel title="Hasar Geçmişi" count={allDamageMarks.length}>
            {allDamageMarks.length === 0 ? (
              <DetailEmpty>Bu araç için kayıtlı hasar bulunmuyor.</DetailEmpty>
            ) : (
              allDamageMarks.map((dm) => (
                <DetailItem
                  key={dm.id}
                  href={dm.orderId ? `/orders/${dm.orderId}` : undefined}
                  title={dm.zone}
                  sub={damageLine(dm)}
                  meta={formatDate(dm.createdAt)}
                />
              ))
            )}
          </DetailPanel>

          <DetailPanel title="Fotoğraf Geçmişi" count={allPhotos.length}>
            {allPhotos.length === 0 ? (
              <DetailEmpty>Bu araç için fotoğraf bulunmuyor.</DetailEmpty>
            ) : (
              <DetailBlock>
                <VehiclePhotoGrid photos={allPhotos} />
              </DetailBlock>
            )}
          </DetailPanel>

          {v.notes ? (
            <DetailPanel title="Notlar">
              <DetailBlock>
                <p className="whitespace-pre-wrap text-[15px] leading-5 text-foreground">{v.notes}</p>
              </DetailBlock>
            </DetailPanel>
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-col gap-7">
          <DetailPanel title="Araç Durumu">
            <DetailField label="İşlem">
              <DetailPill tone={v.intakes.length > 0 ? "success" : "neutral"}>
                {v.intakes.length > 0 ? "İşlem var" : "Pasif"}
              </DetailPill>
            </DetailField>
            {workOrders.length > 0 ? (
              <DetailField label="Açık Araç Kabul">
                <DetailPill tone={openOrderCount > 0 ? "warning" : "neutral"}>{openOrderCount > 0 ? "Var" : "Yok"}</DetailPill>
              </DetailField>
            ) : null}
            {v.intakes.some((i) => i.status === "waiting_approval") ? (
              <DetailField label="Onay Bekliyor">
                <DetailPill tone="warning">Var</DetailPill>
              </DetailField>
            ) : null}
            <DetailField label="Hasar Kaydı">
              <DetailPill tone={allDamageMarks.length > 0 ? "destructive" : "neutral"}>
                {allDamageMarks.length > 0 ? `${allDamageMarks.length} hasar` : "Yok"}
              </DetailPill>
            </DetailField>
            <DetailField label="Fotoğraf">
              <DetailPill tone={allPhotos.length > 0 ? "info" : "neutral"}>
                {allPhotos.length > 0 ? `${allPhotos.length} fotoğraf` : "Yok"}
              </DetailPill>
            </DetailField>
          </DetailPanel>
        </aside>
      </div>

      <AlertDialog
        open={confirmVinOpen}
        onOpenChange={(open) => {
          if (!open && !confirmingVin) setConfirmVinOpen(false)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Şase numarasını teyit et</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-mono text-foreground">{v.vin}</span> numaralı
              şasenin ruhsatla teyit edildiğini onaylıyor musunuz?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={confirmingVin}>Vazgeç</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmVin} disabled={confirmingVin}>
              {confirmingVin ? "Teyit ediliyor…" : "Teyit Et"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function OwnWorkOrderRow({ intake, workshopName }: { intake: OwnWorkOrderIntake; workshopName: string }) {
  const { order } = intake
  return (
    <DetailItem
      href={`/orders/${order.id}`}
      title={<span className="font-mono">{order.workOrderNo || "—"}</span>}
      sub={
        <>
          {intake.customerComplaint ? <span className="block">{intake.customerComplaint}</span> : null}
          <span className="block">{changedPartsLine(order.changedPartLabels)}</span>
        </>
      }
      meta={
        <RowMeta
          badges={
            <>
              <StatusBadge status={order.status} />
              <PaymentBadge status={order.paymentStatus} />
              <WorkshopChip name={workshopName} />
            </>
          }
          text={[
            formatDate(order.createdAt),
            intake.mileageAtIntake ? `${intake.mileageAtIntake.toLocaleString("tr-TR")} km` : null,
            order.estimatedDeliveryAt ? `Tahmini: ${formatDate(order.estimatedDeliveryAt)}` : null,
          ]}
        />
      }
      end={
        <span className="text-[15px] font-semibold tabular-nums text-foreground">
          {order.grandTotal > 0 ? formatTRY(order.grandTotal) : "—"}
        </span>
      }
    />
  )
}

function OtherWorkOrderRow({ order }: { order: CrossWorkshopHistory["orders"][number] }) {
  return (
    <DetailItem
      title={order.complaint || "Şikâyet bilgisi yok"}
      sub={
        <>
          <span className="block">
            {[order.arrivalReason ? arrivalReasonLabel(order.arrivalReason) : null, order.mileage ? `${order.mileage.toLocaleString("tr-TR")} km` : null]
              .filter(Boolean)
              .join(" · ") || "—"}
          </span>
          <span className="block">{changedPartsLine(order.itemLabels)}</span>
        </>
      }
      meta={
        <RowMeta
          badges={
            <>
              <StatusBadge status={order.status} />
              <WorkshopChip name={order.workshopName} city={order.workshopCity} />
            </>
          }
          text={[formatDate(order.servicedAt)]}
        />
      }
    />
  )
}

function changedPartsLine(labels: string[]) {
  return labels.length > 0 ? `Değişen parçalar: ${labels.join(", ")}` : "Değişen parça kaydı yok."
}

function damageLine(dm: { damageType: string; severity: string; note: string | null }) {
  const type = DAMAGE_TYPES[dm.damageType as keyof typeof DAMAGE_TYPES]?.label || dm.damageType
  const severity = DAMAGE_SEVERITY[dm.severity as keyof typeof DAMAGE_SEVERITY]?.label || dm.severity
  return [`${type} · ${severity}`, dm.note].filter(Boolean).join(" — ")
}

/**
 * Liste satırının zaman satırı: rozetler + metin. Rozetler satırın sonundayken
 * telefonda (390 px) başlık sütunu daralıp metin sözcük ortasından kırılıyordu (#1366).
 */
function RowMeta({ badges, text }: { badges: ReactNode; text: Array<string | null> }) {
  const line = text.filter(Boolean).join(" · ")
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
      {badges}
      {line ? <span>{line}</span> : null}
    </span>
  )
}
