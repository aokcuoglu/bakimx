"use client"

import { StatusPill } from "@/components/shared/status-badge"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import {
  ArrowLeft,
  Car,
  User,
  Wrench,
  AlertTriangle,
  Camera,
  BellRing,
  Copy,
  CheckCircle2,
  Plus,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Calendar,
  Gauge,
  Phone,
  FileText,
  Clock,
  ChevronRight,
  ExternalLink,
  Share2,
} from "lucide-react"
import { Plate } from "@/components/shared/plate"
import { PassportQRCode } from "@/components/vehicles/passport-qr-code"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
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
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link href="/vehicles" className="hover:text-foreground inline-flex items-center gap-1">
          <ArrowLeft className="size-4" />
          Araçlar
        </Link>
        <span className="mx-1">/</span>
        <Link href={`/vehicles/${vehicle.id}`} className="hover:text-foreground font-medium truncate">
          {vehicle.plate}
        </Link>
        <span className="mx-1">/</span>
        <span className="text-foreground font-medium">Servis Pasaportu</span>
      </div>

      {/* Vehicle Header */}
      <header className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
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
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href={`/vehicles/${vehicle.id}`}>
                Araç Detayı
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          {/* Service History Timeline */}
          <SectionCard title="Servis Geçmişi" icon={Clock} count={allTimelineEvents.length}>
            {allTimelineEvents.length === 0 ? (
              <EmptyState icon={Clock} text="Henüz servis geçmişi yok" />
            ) : (
              <div className="divide-y divide-border -mx-4 sm:-mx-5">
                {allTimelineEvents.slice(0, 20).map((e, idx) => (
                  <div key={`${e.intakeId}-${idx}`} className="flex items-start gap-3 px-4 sm:px-5 py-2.5">
                    <div className="size-2 rounded-full bg-primary mt-2 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-foreground">{e.description}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{formatDateTime(e.createdAt)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          {/* Work Order History */}
          <SectionCard title="Araç Kabul Geçmişi" icon={Wrench} count={workOrders.length}>
            {workOrders.length === 0 ? (
              <EmptyState icon={Wrench} text="Araç kabulü bulunmuyor" />
            ) : (
              <div className="divide-y divide-border -mx-4 sm:-mx-5">
                {workOrders.map((i) =>
                  i.order ? (
                    <Link
                      key={i.order.id}
                      href={`/orders/${i.order.id}`}
                      className="flex items-center gap-3 px-4 sm:px-5 py-3 hover:bg-muted transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-semibold text-muted-foreground">
                            {i.order.workOrderNo || "—"}
                          </span>
                          <StatusBadge status={i.order.status} />
                          <PaymentStatusBadge status={i.order.paymentStatus} />
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          {i.fuelLevelAtIntake != null && (
                            <FuelGauge value={i.fuelLevelAtIntake} size="sm" showLabel={false} className="shrink-0" />
                          )}
                          <p className="text-xs text-muted-foreground truncate">{i.customerComplaint}</p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-semibold text-foreground">
                          {i.order.grandTotal > 0 ? formatTRY(i.order.grandTotal) : <span className="text-muted-foreground font-normal">—</span>}
                        </p>
                        <p className="text-[11px] text-muted-foreground">{formatDate(i.createdAt)}</p>
                      </div>
                      <ChevronRight className="size-4 text-muted-foreground shrink-0" />
                    </Link>
                  ) : null
                )}
              </div>
            )}
          </SectionCard>

          {/* Damage History */}
          <SectionCard title="Hasar Geçmişi" icon={AlertTriangle} count={allDamageMarks.length}>
            {allDamageMarks.length === 0 ? (
              <EmptyState icon={AlertTriangle} text="Hasar kaydı bulunmuyor" />
            ) : (
              <div className="divide-y divide-border -mx-4 sm:-mx-5">
                {allDamageMarks.map((dm) => {
                  const dt = DAMAGE_TYPES[dm.damageType as keyof typeof DAMAGE_TYPES]
                  const sev = DAMAGE_SEVERITY[dm.severity as keyof typeof DAMAGE_SEVERITY]
                  return (
                    <div key={dm.id} className="px-4 sm:px-5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-semibold text-foreground">{dm.zone}</span>
                            <span className="inline-flex items-center h-4 px-1.5 rounded text-[10px] font-medium text-white" style={{ backgroundColor: dt?.color || "#6B7280" }}>
                              {dt?.label || dm.damageType}
                            </span>
                            <span className="inline-flex items-center h-4 px-1.5 rounded text-[10px] font-medium text-white" style={{ backgroundColor: sev?.color || "#9CA3AF" }}>
                              {sev?.label || dm.severity}
                            </span>
                          </div>
                          {dm.note ? <p className="text-xs text-muted-foreground mt-0.5">{dm.note}</p> : null}
                        </div>
                        <span className="text-[11px] text-muted-foreground shrink-0">{formatDate(dm.createdAt)}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </SectionCard>

          {/* Photo History */}
          <SectionCard title="Fotoğraf Geçmişi" icon={Camera} count={allPhotos.length}>
            {allPhotos.length === 0 ? (
              <EmptyState icon={Camera} text="Fotoğraf bulunmuyor" />
            ) : (
              <VehiclePhotoGrid photos={allPhotos} />
            )}
          </SectionCard>

          {/* Maintenance Reminders */}
          <SectionCard title="Bakım Hatırlatmaları" icon={BellRing} count={reminders.length}>
            {reminders.length === 0 ? (
              <EmptyState icon={BellRing} text="Bakım hatırlatması bulunmuyor" />
            ) : (
              <div className="divide-y divide-border -mx-4 sm:-mx-5">
                {reminders.map((r) => (
                  <Link key={r.id} href={`/reminders/${r.id}`} className="flex items-center gap-3 px-4 sm:px-5 py-3 hover:bg-muted transition-colors">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-foreground">{r.title}</span>
                        <ReminderStatusBadge status={r.status} />
                        <ReminderTypeBadge type={r.type} />
                      </div>
                      <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1">
                        {r.dueDate ? (
                          <span className="inline-flex items-center gap-1"><Calendar className="size-3" />{formatDate(r.dueDate)}</span>
                        ) : null}
                        {r.dueMileage ? (
                          <span className="inline-flex items-center gap-1"><Gauge className="size-3" />{r.dueMileage.toLocaleString("tr-TR")} km</span>
                        ) : null}
                      </div>
                    </div>
                    <ChevronRight className="size-4 text-muted-foreground shrink-0" />
                  </Link>
                ))}
              </div>
            )}
          </SectionCard>
        </div>

        <aside className="space-y-5">
          {/* Customer Summary */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <User className="size-4 text-muted-foreground" />
                Müşteri
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <Link href={`/customers/${customer.id}`} className="flex items-center gap-3 hover:bg-muted rounded-md p-2 -m-2 transition-colors">
                <div className="size-10 rounded-sm bg-muted text-muted-foreground flex items-center justify-center text-sm font-semibold shrink-0">
                  <User className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{customerDisplayName(customer)}</p>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground mt-0.5">
                    <span className="inline-flex items-center gap-1"><Phone className="size-3" />{customer.phone}</span>
                  </div>
                </div>
                <ChevronRight className="size-4 text-muted-foreground shrink-0 ml-auto" />
              </Link>
            </CardContent>
          </Card>

          {/* Quick Stats */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <FileText className="size-4 text-muted-foreground" />
                Özet
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-2">
              <QuickStat label="Toplam Kabul" value={`${intakes.length}`} />
              <QuickStat label="Araç Kabul" value={`${workOrders.length}`} />
              <QuickStat label="Hasar Kaydı" value={`${allDamageMarks.length}`} />
              <QuickStat label="Fotoğraf" value={`${allPhotos.length}`} />
              <QuickStat label="Hatırlatma" value={`${reminders.length}`} />
            </CardContent>
          </Card>

          {/* Share & QR Section */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Share2 className="size-4 text-muted-foreground" />
                Paylaşım & QR Kod
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-4">
              {tokens.length > 0 && (
                <div className="space-y-3">
                  {tokens.map((t) => (
                    <div key={t.id} className="border border-border rounded-md p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-foreground truncate">
                            {t.label || "Pasaport Linki"}
                          </p>
                          <p className="text-[11px] text-muted-foreground font-mono truncate mt-0.5">
                            /p/{t.token.slice(0, 16)}...
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 ml-2">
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

                      <div className="flex flex-wrap gap-1">
                        {t.showWorkOrders && <VisibilityBadge label="Araç Kabulleri" />}
                        {t.showDamages && <VisibilityBadge label="Hasarlar" />}
                        {t.showPhotos && <VisibilityBadge label="Fotoğraflar" />}
                        {t.showReminders && <VisibilityBadge label="Hatırlatmalar" />}
                        {t.showServiceHistory && <VisibilityBadge label="Zaman Çizelgesi" />}
                        {t.showPaymentStatus && <VisibilityBadge label="Ödeme" />}
                      </div>

                      {t.expiresAt && (
                        <p className="text-[11px] text-warning-strong">
                          Son kullanma: {formatDate(t.expiresAt)}
                          {new Date(t.expiresAt) < new Date() ? " (Süresi dolmuş)" : ""}
                        </p>
                      )}

                      {t.isActive && (!t.expiresAt || new Date(t.expiresAt) > new Date()) && (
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
                          <div className="flex justify-center mt-2">
                            <PassportQRCode url={`${typeof window !== "undefined" ? window.location.origin : ""}/p/${t.token}`} size={160} />
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}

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
                  <form
                    onSubmit={form.handleSubmit(handleCreate)}
                    className="border border-border rounded-md p-3 space-y-3"
                  >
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
            </CardContent>
          </Card>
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

function SectionCard({
  title,
  icon: Icon,
  count,
  children,
}: {
  title: string
  icon: React.ComponentType<{ className?: string }>
  count?: number
  children: React.ReactNode
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Icon className="size-4 text-muted-foreground" />
          {title}
          {typeof count === "number" ? <span className="text-xs text-muted-foreground font-normal">({count})</span> : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0">{children}</CardContent>
    </Card>
  )
}

function EmptyState({ icon: Icon, text }: { icon: React.ComponentType<{ className?: string }>; text: string }) {
  return (
    <div className="text-center py-6 text-muted-foreground">
      <Icon className="size-8 mx-auto mb-2 text-muted-foreground/50" />
      <p className="text-sm">{text}</p>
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

function QuickStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold text-foreground">{value}</span>
    </div>
  )
}

function VisibilityBadge({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center h-5 px-1.5 rounded text-[10px] font-medium bg-primary/10 text-primary-strong border border-primary/20">
      {label}
    </span>
  )
}
