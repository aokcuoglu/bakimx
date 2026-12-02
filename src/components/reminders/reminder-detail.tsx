"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import Link from "next/link"
import {
  Pencil,
  BellRing,
  CheckCircle2,
  Calendar,
  Gauge,
  Clock,
  XCircle,
  CalendarClock,
  Wrench,
  User,
  Car,
  FileText,
  Info,
  Loader2,
} from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Input } from "@/components/ui/input"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ReminderStatusBadge, ReminderTypeBadge } from "@/components/reminders/reminder-status-badge"
import { Plate } from "@/components/shared/plate"
import { formatDate, formatDateTime } from "@/lib/utils-client"
import {
  completeReminderAction,
  postponeReminderAction,
  cancelReminderAction,
  createAppointmentFromReminderAction,
} from "@/app/(app)/reminders/actions"
import { newIntakeHref } from "@/lib/intake/entry-links"
import { reminderPostponeSchema, type ReminderPostponeValues } from "@/lib/validations/reminder"

type SafeReminder = {
  id: string
  title: string
  type: string
  status: string
  dueDate: string | null
  dueMileage: number | null
  currentMileage: number | null
  lastServiceDate: string | null
  lastServiceMileage: number | null
  reminderDaysBefore: number | null
  reminderKmBefore: number | null
  preferredChannel: string
  reminderStatus: string
  customerNote: string | null
  internalNote: string | null
  completedAt: string | null
  completedServiceOrderId: string | null
  createdAppointmentId: string | null
  createdAt: string
  updatedAt: string
  customer: {
    id: string
    firstName: string | null
    lastName: string | null
    fullName: string | null
    companyName: string | null
    type: string
    phone: string
  }
  vehicle: {
    id: string
    plate: string
    brand: string
    model: string
    mileage: number | null
  }
  createdAppointment: {
    id: string
    appointmentNo: string
    status: string
    appointmentAt: string
  } | null
}

function customerDisplayName(c: SafeReminder["customer"]): string {
  if (c.type === "corporate") return c.companyName || "Kurumsal Müşteri"
  return c.fullName || [c.firstName, c.lastName].filter(Boolean).join(" ") || "Müşteri"
}

export function ReminderDetail({ reminder }: { reminder: SafeReminder }) {
  const router = useRouter()
  const [actionLoading, setActionLoading] = useState(false)
  const [actionError, setActionError] = useState("")
  const [showPostpone, setShowPostpone] = useState(false)
  const postponeForm = useForm<ReminderPostponeValues>({
    resolver: zodResolver(reminderPostponeSchema),
    defaultValues: { dueDate: "", dueMileage: "" },
  })

  const isActive = ["upcoming", "due_soon", "overdue"].includes(reminder.status)
  const isTerminal = ["completed", "cancelled"].includes(reminder.status)

  async function handleAction(action: string) {
    setActionLoading(true)
    setActionError("")
    try {
      const form = new FormData()
      form.append("id", reminder.id)

      switch (action) {
        case "complete": {
          const res = await completeReminderAction(form)
          if (res?.error) {
            setActionError(res.error)
            return
          }
          router.refresh()
          break
        }
        case "cancel": {
          const res = await cancelReminderAction(form)
          if (res?.error) {
            setActionError(res.error)
            return
          }
          router.refresh()
          break
        }
        case "create-appointment": {
          const result = await createAppointmentFromReminderAction(form)
          if ("gate" in result) {
            setActionError(result.error)
            return
          }
          if (result.redirect) {
            router.push(result.redirect)
            return
          }
          if (result.error) {
            setActionError(result.error)
            return
          }
          router.refresh()
          break
        }
      }
    } catch {
      setActionError("İşlem tamamlanamadı. Lütfen tekrar deneyin.")
    } finally {
      setActionLoading(false)
    }
  }

  async function handlePostpone(values: ReminderPostponeValues) {
    setActionLoading(true)
    setActionError("")
    try {
      const form = new FormData()
      form.append("id", reminder.id)
      form.append("dueDate", values.dueDate)
      form.append("dueMileage", values.dueMileage)
      const res = await postponeReminderAction(form)
      if (res?.error) {
        setActionError(res.error)
        return
      }
      router.refresh()
      postponeForm.reset()
      setShowPostpone(false)
    } catch {
      setActionError("İşlem tamamlanamadı. Lütfen tekrar deneyin.")
    } finally {
      setActionLoading(false)
    }
  }

  return (
    <Collapsible open={showPostpone} onOpenChange={setShowPostpone} className="space-y-5 sm:space-y-6">
      {actionError ? (
        <Alert variant="destructive"><AlertDescription>{actionError}</AlertDescription></Alert>
      ) : null}

      <header className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-12 rounded-md bg-navy flex items-center justify-center text-navy-foreground shrink-0">
              <BellRing className="size-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <ReminderStatusBadge status={reminder.status} size="md" />
                <ReminderTypeBadge type={reminder.type} />
              </div>
              <div className="mt-1 flex items-center gap-3 text-xs sm:text-sm text-muted-foreground flex-wrap">
                {reminder.dueDate ? (
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="size-3.5" />
                    {formatDate(reminder.dueDate)}
                  </span>
                ) : null}
                {reminder.dueMileage ? (
                  <span className="inline-flex items-center gap-1">
                    <Gauge className="size-3.5" />
                    {reminder.dueMileage.toLocaleString("tr-TR")} km
                  </span>
                ) : null}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isActive ? (
              <>
                <Button
                  type="button"
                  variant="success"
                  size="compact"
                  onClick={() => handleAction("complete")}
                  disabled={actionLoading}
                >
                  {actionLoading ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                  <span className="hidden sm:inline">Tamamlandı</span>
                </Button>
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="outline" size="compact" aria-label="Ertele">
                    <Clock className="size-4" />
                    <span className="hidden sm:inline">Ertele</span>
                  </Button>
                </CollapsibleTrigger>
              </>
            ) : null}
            {!isTerminal ? (
              <Button
                type="button"
                variant="destructive-outline"
                size="compact"
                onClick={() => handleAction("cancel")}
                disabled={actionLoading}
                aria-label="İptal"
              >
                <XCircle className="size-4" />
                <span className="hidden sm:inline">İptal</span>
              </Button>
            ) : null}
            <Button variant="outline" size="sm" asChild>
              <Link href={`/reminders/${reminder.id}/edit`}>
                <Pencil className="size-4" />
                <span className="hidden sm:inline">Düzenle</span>
              </Link>
            </Button>
          </div>
        </div>

        {isActive ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {!reminder.createdAppointmentId ? (
              <Button
                type="button"
                variant="tint"
                size="xs"
                onClick={() => handleAction("create-appointment")}
                disabled={actionLoading}
              >
                <CalendarClock className="size-3.5" />
                Randevu Oluştur
              </Button>
            ) : null}
            <Button variant="secondary" size="compact" asChild>
              <Link href={newIntakeHref({ customerId: reminder.customer.id, vehicleId: reminder.vehicle.id, back: `/reminders/${reminder.id}` })}>
                <Wrench className="size-3.5" />
                Araç Kabul Oluştur
              </Link>
            </Button>
          </div>
        ) : null}
      </header>

      <CollapsibleContent>
        <Card className="border-warning/20 bg-warning/5">
          <CardHeader>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Clock className="size-4" />
              Hatırlatmayı Ertele
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <Form {...postponeForm}>
              <form onSubmit={postponeForm.handleSubmit(handlePostpone)} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    control={postponeForm.control}
                    name="dueDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Yeni Tarih</FormLabel>
                        <FormControl>
                          <Input type="date" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={postponeForm.control}
                    name="dueMileage"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Yeni KM</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min="1"
                            placeholder="Örn: 20000"
                            {...field}
                            onChange={(e) => {
                              field.onChange(e)
                              postponeForm.clearErrors("dueDate")
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="foreground" type="submit" disabled={actionLoading} size="sm" className="gap-1.5">
                    {actionLoading ? <Loader2 className="size-3.5 animate-spin" /> : null}
                    Ertele
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => {
                    postponeForm.reset()
                    setShowPostpone(false)
                  }}>
                    Vazgeç
                  </Button>
                </div>
              </form>
            </Form>
          </CardContent>
        </Card>
      </CollapsibleContent>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <BellRing className="size-4 text-muted-foreground" />
                Hatırlatma Detayı
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <DetailItem label="Başlık" value={reminder.title} />
                <DetailItem label="Bakım Türü" value={<ReminderTypeBadge type={reminder.type} />} />
                <DetailItem label="Durum" value={<ReminderStatusBadge status={reminder.status} />} />
                <DetailItem label="Planlanan Tarih" value={reminder.dueDate ? formatDate(reminder.dueDate) : "—"} />
                <DetailItem label="Planlanan KM" value={reminder.dueMileage ? `${reminder.dueMileage.toLocaleString("tr-TR")} km` : "—"} />
                <DetailItem label="Mevcut KM" value={reminder.currentMileage != null ? `${reminder.currentMileage.toLocaleString("tr-TR")} km` : "—"} />
                <DetailItem label="Son Bakım Tarihi" value={reminder.lastServiceDate ? formatDate(reminder.lastServiceDate) : "—"} />
                <DetailItem label="Son Bakım KM" value={reminder.lastServiceMileage ? `${reminder.lastServiceMileage.toLocaleString("tr-TR")} km` : "—"} />
                <DetailItem label="Uyarı (gün)" value={reminder.reminderDaysBefore != null ? `${reminder.reminderDaysBefore} gün` : "—"} />
                <DetailItem label="Uyarı (km)" value={reminder.reminderKmBefore != null ? `${reminder.reminderKmBefore} km` : "—"} />
                <DetailItem label="Kanal" value={channelLabel(reminder.preferredChannel)} />
                <DetailItem label="Hatırlatma Durumu" value={reminderStatusLabel(reminder.reminderStatus)} />
                {reminder.completedAt ? (
                  <DetailItem label="Tamamlanma" value={formatDateTime(reminder.completedAt)} />
                ) : null}
              </dl>
            </CardContent>
          </Card>

          {reminder.customerNote ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <FileText className="size-4 text-muted-foreground" />
                  Müşteri Notu
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <p className="text-sm text-foreground whitespace-pre-wrap">{reminder.customerNote}</p>
              </CardContent>
            </Card>
          ) : null}

          {reminder.internalNote ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <FileText className="size-4 text-muted-foreground" />
                  İç Not
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <p className="text-sm text-foreground whitespace-pre-wrap">{reminder.internalNote}</p>
              </CardContent>
            </Card>
          ) : null}

          {reminder.createdAppointment ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <CalendarClock className="size-4 text-muted-foreground" />
                  Oluşturulan Randevu
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <Link
                  href={`/appointments/${reminder.createdAppointment.id}`}
                  className="flex items-center gap-3 rounded-md border border-border p-3 hover:bg-muted transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">
                      {reminder.createdAppointment.appointmentNo}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(reminder.createdAppointment.appointmentAt)}
                    </p>
                  </div>
                  <span className="text-xs text-primary font-medium">Görüntüle</span>
                </Link>
              </CardContent>
            </Card>
          ) : null}
        </div>

        <aside className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <User className="size-4 text-muted-foreground" />
                Müşteri
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <Link
                href={`/customers/${reminder.customer.id}`}
                className="flex items-center gap-3 rounded-md p-2 -m-2 hover:bg-muted transition-colors"
              >
                <div className="size-10 rounded-md bg-muted text-muted-foreground flex items-center justify-center text-sm font-semibold shrink-0">
                  <User className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground hover:text-primary transition-colors">
                    {customerDisplayName(reminder.customer)}
                  </p>
                  <p className="text-xs text-muted-foreground">{reminder.customer.phone}</p>
                </div>
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Car className="size-4 text-muted-foreground" />
                Araç
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <Link
                href={`/vehicles/${reminder.vehicle.id}`}
                className="flex items-center gap-3 rounded-md p-2 -m-2 hover:bg-muted transition-colors"
              >
                <div className="size-10 rounded-md bg-navy text-navy-foreground flex items-center justify-center shrink-0">
                  <Car className="size-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Plate plate={reminder.vehicle.plate} />
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {reminder.vehicle.brand} {reminder.vehicle.model}
                  </p>
                  {reminder.vehicle.mileage != null ? (
                    <p className="text-xs text-muted-foreground">
                      KM: {reminder.vehicle.mileage.toLocaleString("tr-TR")}
                    </p>
                  ) : null}
                </div>
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Info className="size-4 text-muted-foreground" />
                Kayıt Bilgileri
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Oluşturulma</span>
                <span className="text-foreground">{formatDate(reminder.createdAt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Güncelleme</span>
                <span className="text-foreground">{formatDate(reminder.updatedAt)}</span>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-2">
            {isActive ? (
              <Button variant="outline" className="w-full" asChild>
                <Link href={newIntakeHref({ customerId: reminder.customer.id, vehicleId: reminder.vehicle.id, back: `/reminders/${reminder.id}` })}>
                  <Wrench className="size-4" />
                  Araç Kabul Oluştur
                </Link>
              </Button>
            ) : null}
            <Button variant="outline" className="w-full" asChild>
              <Link href={`/reminders/${reminder.id}/edit`}>
                <Pencil className="size-4" />
                Düzenle
              </Link>
            </Button>
          </div>
        </aside>
      </div>
    </Collapsible>
  )
}

function DetailItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-muted/50 px-3 py-2">
      <dt className="text-[11px] text-muted-foreground font-medium">{label}</dt>
      <dd className="text-sm font-medium text-foreground mt-0.5">{value}</dd>
    </div>
  )
}

function channelLabel(c: string): string {
  const labels: Record<string, string> = {
    none: "Yok",
    sms: "SMS",
    whatsapp: "WhatsApp",
    phone: "Telefon",
    email: "E-posta",
  }
  return labels[c] || c
}

function reminderStatusLabel(s: string): string {
  const labels: Record<string, string> = {
    none: "Yok",
    pending: "Bekliyor",
    sent: "Gönderildi",
    failed: "Başarısız",
  }
  return labels[s] || s
}
