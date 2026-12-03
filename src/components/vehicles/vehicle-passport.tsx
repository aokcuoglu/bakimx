"use client"

import { StatusPill } from "@/components/shared/status-badge"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import {
  Car,
  Copy,
  CheckCircle2,
  Plus,
  ToggleLeft,
  ToggleRight,
  Trash2,
  ExternalLink,
} from "lucide-react"
import { Plate } from "@/components/shared/plate"
import { PassportQRCode } from "@/components/vehicles/passport-qr-code"
import {
  DetailBlock,
  DetailEmpty,
  DetailField,
  DetailItem,
  DetailPanel,
  DetailPill,
} from "@/components/shared/detail-surface"
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"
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
import { ORDER_STATUS, PAYMENT_STATUS, DAMAGE_TYPES, DAMAGE_SEVERITY, MAINTENANCE_REMINDER_TYPES, MAINTENANCE_REMINDER_STATUS, vehicleTypeLabel } from "@/lib/constants"
import { formatTRY, formatMileage, customerDisplayName } from "@/lib/format"
import { FuelGauge } from "@/components/intake/fuel-gauge"
import { VehiclePhotoGrid } from "@/components/vehicles/vehicle-photo-history"
import { formatDate, formatDateTime } from "@/lib/utils-client"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import {
  passportLinkDefaults,
  passportLinkPayload,
  passportLinkSchema,
  type PassportLinkValues,
} from "@/lib/validations/vehicle-passport"
import { toast } from "sonner"
import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"

type PassportData = {
  vehicle: {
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
  }
  customer: {
    id: string
    type: string
    firstName: string | null
    lastName: string | null
    fullName: string | null
    companyName: string | null
    contactName: string | null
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
    timelineEvents: Array<{ eventType: string; description: string; createdAt: string }>
    order: {
      id: string
      workOrderNo: string | null
      status: string
      paymentStatus: string
      grandTotal: number
      estimatedDeliveryAt: string | null
      items: Array<{ type: string; name: string; quantity: number; unitPrice: number | null; totalPrice: number | null }>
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
      phase: string | null
      createdAt: string
    }>
  }>
  reminders: Array<{
    id: string
    title: string
    type: string
    status: string
    dueDate: string | null
    dueMileage: number | null
    customerNote: string | null
    internalNote: string | null
    completedAt: string | null
    lastServiceDate: string | null
    lastServiceMileage: number | null
  }>
  tokens: Array<{
    id: string
    token: string
    label: string | null
    isActive: boolean
    expiresAt: string | null
    showServiceHistory: boolean
    showWorkOrders: boolean
    showDamages: boolean
    showPhotos: boolean
    showReminders: boolean
    showPaymentStatus: boolean
    createdAt: string
  }>
  workshop: {
    name: string
    phone: string
    city: string
    address: string
    logoUrl: string | null
  }
}

const VISIBILITY_OPTIONS = [
  { name: "showServiceHistory", label: "Zaman Çizelgesi" },
  { name: "showWorkOrders", label: "Araç Kabulleri" },
  { name: "showDamages", label: "Hasarlar" },
  { name: "showPhotos", label: "Fotoğraflar" },
  { name: "showReminders", label: "Hatırlatmalar" },
  { name: "showPaymentStatus", label: "Ödeme Durumu" },
] as const satisfies readonly { name: keyof PassportLinkValues; label: string }[]

export function VehiclePassport({ data }: { data: PassportData }) {
  const { vehicle, customer, intakes, reminders, tokens } = data
  const workOrders = intakes.filter((i) => i.order)
  const allDamageMarks = intakes.flatMap((i) =>
    i.damageMarks.map((dm) => ({ ...dm, intakeId: i.id, intakeDate: i.createdAt }))
  )
  const allPhotos = intakes.flatMap((i) =>
    i.photos.map((p) => ({ ...p, intakeId: i.id }))
  )
  const allTimelineEvents = intakes
    .flatMap((i) => i.timelineEvents.map((e) => ({ ...e, intakeId: i.id })))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())

  const [creating, setCreating] = useState(false)
  const [toggling, setToggling] = useState<string | null>(null)
  const [deleteToken, setDeleteToken] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const form = useForm<PassportLinkValues>({
    resolver: zodResolver(passportLinkSchema),
    defaultValues: passportLinkDefaults,
  })

  async function handleCreate(values: PassportLinkValues) {
    setCreating(true)
    try {
      const res = await branchFetch(`/api/vehicles/${vehicle.id}/passport`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(passportLinkPayload(values)),
      })
      if (res.ok) window.location.reload()
      else toast.error("Paylaşım bağlantısı oluşturulamadı.")
    } catch (err) {
      toast.error(branchFetchErrorMessage(err, "Paylaşım bağlantısı oluşturulamadı."))
    } finally {
      setCreating(false)
    }
  }

  async function handleToggle(tokenId: string, currentlyActive: boolean) {
    setToggling(tokenId)
    try {
      const token = tokens.find((t) => t.id === tokenId)
      if (!token) return
      const res = await branchFetch(`/api/vehicles/${vehicle.id}/passport/${tokenId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !currentlyActive }),
      })
      if (res.ok) window.location.reload()
      else toast.error("Bağlantı durumu güncellenemedi.")
    } catch (err) {
      toast.error(branchFetchErrorMessage(err, "Bağlantı durumu güncellenemedi."))
    } finally {
      setToggling(null)
    }
  }

  async function handleDelete() {
    if (!deleteToken) return
    setDeleting(true)
    try {
      const res = await branchFetch(`/api/vehicles/${vehicle.id}/passport/${deleteToken}`, {
        method: "DELETE",
      })
      if (res.ok) window.location.reload()
      else toast.error("Bağlantı silinemedi.")
    } catch (err) {
      toast.error(branchFetchErrorMessage(err, "Bağlantı silinemedi."))
    } finally {
      setDeleting(false)
    }
  }

  async function handleCopy(token: string) {
    try {
      const url = `${window.location.origin}/p/${token}`
      await navigator.clipboard.writeText(url)
      setCopied(token)
      setTimeout(() => setCopied(null), 2000)
    } catch {}
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Vehicle Header */}
      <header className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-12 rounded-md bg-navy flex items-center justify-center text-navy-foreground shrink-0">
              <Car className="size-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Plate plate={vehicle.plate} size="lg" />
                <h2 className="text-lg sm:text-xl font-bold text-foreground truncate">
                  {vehicle.brand} {vehicle.model}
                </h2>
              </div>
              <div className="mt-1 flex items-center gap-2 text-xs sm:text-sm text-muted-foreground flex-wrap">
                {vehicle.vehicleType ? <span>{vehicleTypeLabel(vehicle.vehicleType)}</span> : null}
                {vehicle.modelYear ? <span>{vehicle.modelYear}</span> : null}
                {vehicle.color ? <span>{vehicle.color}</span> : null}
                {vehicle.mileage ? <span>{formatMileage(vehicle.mileage)}</span> : null}
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-7 lg:grid-cols-3 lg:gap-x-6">
        <div className="flex min-w-0 flex-col gap-7 lg:col-span-2">
          <DetailPanel title="Servis Geçmişi" count={Math.min(allTimelineEvents.length, 20)}>
            {allTimelineEvents.length === 0 ? (
              <DetailEmpty>Henüz servis geçmişi yok.</DetailEmpty>
            ) : (
              allTimelineEvents.slice(0, 20).map((e, idx) => (
                <DetailItem key={`${e.intakeId}-${idx}`} title={e.description} meta={formatDateTime(e.createdAt)} />
              ))
            )}
          </DetailPanel>

          <DetailPanel title="Araç Kabul Geçmişi" count={workOrders.length}>
            {workOrders.length === 0 ? (
              <DetailEmpty>Araç kabulü bulunmuyor.</DetailEmpty>
            ) : (
              workOrders.map((i) =>
                i.order ? (
                  <DetailItem
                    key={i.order.id}
                    href={`/orders/${i.order.id}`}
                    title={<span className="font-mono">{i.order.workOrderNo || "—"}</span>}
                    sub={
                      i.customerComplaint || i.fuelLevelAtIntake != null ? (
                        <span className="flex items-center gap-2">
                          {i.fuelLevelAtIntake != null ? (
                            <FuelGauge value={i.fuelLevelAtIntake} size="sm" showLabel={false} className="shrink-0" />
                          ) : null}
                          <span className="min-w-0 truncate">{i.customerComplaint}</span>
                        </span>
                      ) : undefined
                    }
                    meta={
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <StatusBadge status={i.order.status} />
                        <PaymentStatusBadge status={i.order.paymentStatus} />
                        <span>{formatDate(i.createdAt)}</span>
                      </span>
                    }
                    end={
                      <span className="text-[15px] font-semibold tabular-nums text-foreground">
                        {i.order.grandTotal > 0 ? formatTRY(i.order.grandTotal) : "—"}
                      </span>
                    }
                  />
                ) : null,
              )
            )}
          </DetailPanel>

          <DetailPanel title="Hasar Geçmişi" count={allDamageMarks.length}>
            {allDamageMarks.length === 0 ? (
              <DetailEmpty>Hasar kaydı bulunmuyor.</DetailEmpty>
            ) : (
              allDamageMarks.map((dm) => {
                const dt = DAMAGE_TYPES[dm.damageType as keyof typeof DAMAGE_TYPES]
                const sev = DAMAGE_SEVERITY[dm.severity as keyof typeof DAMAGE_SEVERITY]
                return (
                  <DetailItem
                    key={dm.id}
                    title={dm.zone}
                    sub={[`${dt?.label || dm.damageType} · ${sev?.label || dm.severity}`, dm.note].filter(Boolean).join(" — ")}
                    meta={formatDate(dm.createdAt)}
                  />
                )
              })
            )}
          </DetailPanel>

          <DetailPanel title="Fotoğraf Geçmişi" count={allPhotos.length}>
            {allPhotos.length === 0 ? (
              <DetailEmpty>Fotoğraf bulunmuyor.</DetailEmpty>
            ) : (
              <DetailBlock>
                <VehiclePhotoGrid photos={allPhotos} />
              </DetailBlock>
            )}
          </DetailPanel>

          <DetailPanel title="Bakım Hatırlatmaları" count={reminders.length}>
            {reminders.length === 0 ? (
              <DetailEmpty>Bakım hatırlatması bulunmuyor.</DetailEmpty>
            ) : (
              reminders.map((r) => (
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
        </div>

        <aside className="flex min-w-0 flex-col gap-7">
          <DetailPanel title="Müşteri">
            <DetailItem href={`/customers/${customer.id}`} title={customerDisplayName(customer)} sub={customer.phone} />
          </DetailPanel>

          <DetailPanel title="Özet">
            <DetailField label="Toplam Kabul">{intakes.length}</DetailField>
            <DetailField label="Araç Kabul">{workOrders.length}</DetailField>
            <DetailField label="Hasar Kaydı">{allDamageMarks.length}</DetailField>
            <DetailField label="Fotoğraf">{allPhotos.length}</DetailField>
            <DetailField label="Hatırlatma">{reminders.length}</DetailField>
          </DetailPanel>

          <DetailPanel title="Paylaşım & QR Kod">
            {tokens.map((t) => {
              const expired = t.expiresAt ? new Date(t.expiresAt) < new Date() : false
              return (
                <DetailBlock key={t.id} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-medium leading-5 text-foreground">
                        {t.label || "Pasaport Linki"}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                        /p/{t.token.slice(0, 16)}...
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t.isActive ? "Deaktif et" : "Aktif et"}
                            onClick={() => handleToggle(t.id, t.isActive)}
                            disabled={toggling === t.id}
                          >
                            {t.isActive ? (
                              <ToggleRight className="size-5 text-success-strong" />
                            ) : (
                              <ToggleLeft className="size-5 text-muted-foreground" />
                            )}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">{t.isActive ? "Deaktif et" : "Aktif et"}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Sil"
                            onClick={() => setDeleteToken(t.id)}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">Sil</TooltipContent>
                      </Tooltip>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {t.showWorkOrders && <DetailPill tone="info">Araç Kabulleri</DetailPill>}
                    {t.showDamages && <DetailPill tone="info">Hasarlar</DetailPill>}
                    {t.showPhotos && <DetailPill tone="info">Fotoğraflar</DetailPill>}
                    {t.showReminders && <DetailPill tone="info">Hatırlatmalar</DetailPill>}
                    {t.showServiceHistory && <DetailPill tone="info">Zaman Çizelgesi</DetailPill>}
                    {t.showPaymentStatus && <DetailPill tone="info">Ödeme</DetailPill>}
                  </div>

                  {t.expiresAt && (
                    <p className="text-xs text-warning-strong">
                      Son kullanma: {formatDate(t.expiresAt)}
                      {expired ? " (Süresi dolmuş)" : ""}
                    </p>
                  )}

                  {t.isActive && !expired && (
                    <>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => handleCopy(t.token)}
                          className="flex-1"
                        >
                          {copied === t.token ? <CheckCircle2 className="size-3.5 text-success-strong" /> : <Copy className="size-3.5" />}
                          {copied === t.token ? "Kopyalandı!" : "Linki Kopyala"}
                        </Button>
                        <Button variant="outline" asChild>
                          <Link href={`/p/${t.token}`} target="_blank">
                            <ExternalLink className="size-3.5" />
                            Önizle
                          </Link>
                        </Button>
                      </div>
                      <div className="flex justify-center">
                        <PassportQRCode url={`${typeof window !== "undefined" ? window.location.origin : ""}/p/${t.token}`} size={160} />
                      </div>
                    </>
                  )}
                </DetailBlock>
              )
            })}

            <DetailBlock>
              {!showCreateForm ? (
                <Button
                  variant="navy"
                  className="w-full"
                  onClick={() => setShowCreateForm(true)}
                >
                  <Plus className="size-4" />
                  Yeni Pasaport Linki Oluştur
                </Button>
              ) : (
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(handleCreate)} className="space-y-3">
                    <FormField
                      control={form.control}
                      name="label"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs text-muted-foreground">Etiket (opsiyonel)</FormLabel>
                          <FormControl>
                            <Input type="text" placeholder="örn: Müşteri paylaşımı" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="expiresAt"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs text-muted-foreground">Son kullanma tarihi (opsiyonel)</FormLabel>
                          <FormControl>
                            <Input type="date" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <fieldset className="space-y-1.5">
                      <legend className="text-xs font-medium text-muted-foreground mb-2">Görünürlük</legend>
                      {VISIBILITY_OPTIONS.map(({ name, label }) => (
                        <FormField
                          key={name}
                          control={form.control}
                          name={name}
                          render={({ field }) => (
                            <FormItem className="flex items-center justify-between gap-2">
                              <FormLabel className="flex-1 min-h-(--control-h) text-sm font-normal text-foreground cursor-pointer touch-manipulation">
                                {label}
                              </FormLabel>
                              <FormControl>
                                <Checkbox
                                  checked={field.value}
                                  onCheckedChange={(c) => field.onChange(c === true)}
                                />
                              </FormControl>
                            </FormItem>
                          )}
                        />
                      ))}
                    </fieldset>
                    <div className="flex gap-2">
                      <Button type="submit" variant="navy" className="flex-1" disabled={creating}>
                        {creating ? "Oluşturuluyor..." : "Oluştur"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setShowCreateForm(false)
                          form.reset(passportLinkDefaults)
                        }}
                      >
                        İptal
                      </Button>
                    </div>
                  </form>
                </Form>
              )}
            </DetailBlock>
          </DetailPanel>
        </aside>
      </div>

      <AlertDialog
        open={deleteToken !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteToken(null)
            setDeleting(false)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Pasaport linkini sil</AlertDialogTitle>
            <AlertDialogDescription>
              Bu pasaport token&apos;ını silmek istediğinize emin misiniz? Bu işlem geri alınamaz.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Vazgeç</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting ? "Siliniyor…" : "Sil"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const info = ORDER_STATUS[status as keyof typeof ORDER_STATUS]
  return (
    <StatusPill label={info?.label || status} tone={info?.tone} />
  )
}

function PaymentStatusBadge({ status }: { status: string }) {
  const info = PAYMENT_STATUS[status as keyof typeof PAYMENT_STATUS]
  return (
    <StatusPill label={info?.label || status} tone={info?.tone} />
  )
}

function ReminderStatusBadge({ status }: { status: string }) {
  const info = MAINTENANCE_REMINDER_STATUS[status as keyof typeof MAINTENANCE_REMINDER_STATUS]
  return (
    <StatusPill label={info?.label || status} tone={info?.tone} />
  )
}

function ReminderTypeBadge({ type }: { type: string }) {
  const info = MAINTENANCE_REMINDER_TYPES[type as keyof typeof MAINTENANCE_REMINDER_TYPES]
  return (
    <StatusPill label={info?.label || type} tone="primary" />
  )
}
