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
  Loader2,
} from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Input } from "@/components/ui/input"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import {
  DetailBlock,
  DetailField,
  DetailItem,
  DetailPanel,
} from "@/components/shared/detail-surface"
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

      <header className="rounded-lg bg-card p-4 sm:p-5">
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
        <DetailPanel title="Hatırlatmayı Ertele">
          <DetailBlock>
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
          </DetailBlock>
        </DetailPanel>
      </CollapsibleContent>

      <div className="grid grid-cols-1 gap-7 lg:grid-cols-3 lg:gap-x-6">
        <div className="flex min-w-0 flex-col gap-7 lg:col-span-2">
          <DetailPanel title="Hatırlatma Detayı">
            <DetailField label="Başlık">{reminder.title}</DetailField>
            <DetailField label="Bakım Türü"><ReminderTypeBadge type={reminder.type} /></DetailField>
            <DetailField label="Durum"><ReminderStatusBadge status={reminder.status} /></DetailField>
            <DetailField label="Planlanan Tarih">{reminder.dueDate ? formatDate(reminder.dueDate) : "—"}</DetailField>
            <DetailField label="Planlanan KM">{reminder.dueMileage ? `${reminder.dueMileage.toLocaleString("tr-TR")} km` : "—"}</DetailField>
            <DetailField label="Mevcut KM">{reminder.currentMileage != null ? `${reminder.currentMileage.toLocaleString("tr-TR")} km` : "—"}</DetailField>
            <DetailField label="Son Bakım Tarihi">{reminder.lastServiceDate ? formatDate(reminder.lastServiceDate) : "—"}</DetailField>
            <DetailField label="Son Bakım KM">{reminder.lastServiceMileage ? `${reminder.lastServiceMileage.toLocaleString("tr-TR")} km` : "—"}</DetailField>
            <DetailField label="Uyarı (gün)">{reminder.reminderDaysBefore != null ? `${reminder.reminderDaysBefore} gün` : "—"}</DetailField>
            <DetailField label="Uyarı (km)">{reminder.reminderKmBefore != null ? `${reminder.reminderKmBefore} km` : "—"}</DetailField>
            <DetailField label="Kanal">{channelLabel(reminder.preferredChannel)}</DetailField>
            <DetailField label="Hatırlatma Durumu">{reminderStatusLabel(reminder.reminderStatus)}</DetailField>
            {reminder.completedAt ? (
              <DetailField label="Tamamlanma">{formatDateTime(reminder.completedAt)}</DetailField>
            ) : null}
          </DetailPanel>

          {reminder.customerNote ? (
            <DetailPanel title="Müşteri Notu">
              <DetailBlock>
                <p className="whitespace-pre-wrap text-[15px] text-foreground">{reminder.customerNote}</p>
              </DetailBlock>
            </DetailPanel>
          ) : null}

          {reminder.internalNote ? (
            <DetailPanel title="İç Not">
              <DetailBlock>
                <p className="whitespace-pre-wrap text-[15px] text-foreground">{reminder.internalNote}</p>
              </DetailBlock>
            </DetailPanel>
          ) : null}

          {reminder.createdAppointment ? (
            <DetailPanel title="Oluşturulan Randevu">
              <DetailItem
                href={`/appointments/${reminder.createdAppointment.id}`}
                title={reminder.createdAppointment.appointmentNo}
                sub={formatDate(reminder.createdAppointment.appointmentAt)}
              />
            </DetailPanel>
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-col gap-7">
          <DetailPanel title="Müşteri">
            <DetailItem
              href={`/customers/${reminder.customer.id}`}
              title={customerDisplayName(reminder.customer)}
              sub={reminder.customer.phone}
            />
          </DetailPanel>

          <DetailPanel title="Araç">
            <DetailItem
              href={`/vehicles/${reminder.vehicle.id}`}
              start={<Plate plate={reminder.vehicle.plate} size="sm" />}
              title={`${reminder.vehicle.brand} ${reminder.vehicle.model}`}
              sub={
                reminder.vehicle.mileage != null
                  ? `KM: ${reminder.vehicle.mileage.toLocaleString("tr-TR")}`
                  : undefined
              }
            />
          </DetailPanel>

          <DetailPanel title="Kayıt Bilgileri">
            <DetailField label="Oluşturulma">{formatDate(reminder.createdAt)}</DetailField>
            <DetailField label="Güncelleme">{formatDate(reminder.updatedAt)}</DetailField>
          </DetailPanel>

          <DetailPanel title="İşlemler" bare>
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
          </DetailPanel>
        </aside>
      </div>
    </Collapsible>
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
