"use client"

import { StatusPill } from "@/components/shared/status-badge"
import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  DetailBlock,
  DetailField,
  DetailItem,
  DetailPanel,
  DetailPanelLink,
} from "@/components/shared/detail-surface"
import { AppointmentStatusBadge } from "@/components/appointments/appointment-status-badge"
import { Plate } from "@/components/shared/plate"
import { APPOINTMENT_STATUS, type AppointmentStatusKey, REMINDER_STATUS } from "@/lib/constants"
import { customerDisplayName } from "@/lib/format"
import { formatDateTime } from "@/lib/utils-client"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  updateAppointmentStatusAction,
  convertAppointmentToWorkOrderAction,
} from "@/app/(app)/appointments/actions"
import { CalendarClock, Info, Loader2, Wrench, XCircle, Share2 } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { useFormStatus } from "react-dom"

type AppointmentDetailData = {
  id: string
  appointmentNo: string
  status: string
  appointmentAt: string
  estimatedDurationMinutes: number | null
  title: string | null
  customerRequest: string | null
  internalNote: string | null
  reminderStatus: string
  createdAt: string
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
  } | null
  convertedServiceOrder: { id: string; workOrderNo: string | null } | null
}

const ALLOWED_TRANSITIONS: Record<string, AppointmentStatusKey[]> = {
  scheduled: ["confirmed", "arrived", "cancelled", "no_show"],
  confirmed: ["arrived", "completed", "cancelled", "no_show"],
  arrived: ["completed", "converted", "no_show"],
  no_show: ["scheduled"],
}

function SubmitButton({ label, loading }: { label: string; loading?: boolean }) {
  const { pending } = useFormStatus()
  const isPending = pending || loading
  return (
    <Button variant="foreground" type="submit" disabled={isPending} size="sm">
      {isPending ? <Loader2 className="size-3.5 animate-spin" /> : null}
      {label}
    </Button>
  )
}

export function AppointmentDetail({
  appointment,
}: {
  appointment: AppointmentDetailData
}) {
  const router = useRouter()
  const [statusUpdateError, setStatusUpdateError] = useState("")
  const [convertError, setConvertError] = useState("")
  const [converting, setConverting] = useState(false)
  const [statusUpdating, setStatusUpdating] = useState(false)
  const [selectedStatus, setSelectedStatus] = useState(appointment.status)

  const isConverted = appointment.status === "converted"
  const isCancelled = appointment.status === "cancelled"
  const isTerminal = isConverted || isCancelled
  const transitions = ALLOWED_TRANSITIONS[appointment.status] || []

  async function handleStatusUpdate(formData: FormData) {
    setStatusUpdateError("")
    setStatusUpdating(true)
    try {
      formData.set("appointmentId", appointment.id)
      const result = await updateAppointmentStatusAction(formData)
      if (result.success) {
        router.refresh()
      } else {
        setStatusUpdateError(result.error || "Durum güncellenemedi")
      }
    } catch {
      setStatusUpdateError("Bir hata oluştu")
    } finally {
      setStatusUpdating(false)
    }
  }

  async function handleConvert() {
    setConvertError("")
    setConverting(true)
    try {
      const formData = new FormData()
      formData.set("appointmentId", appointment.id)
      const result = await convertAppointmentToWorkOrderAction(formData)
      if (result.success && result.orderId) {
        router.push(`/orders/${result.orderId}`)
      } else {
        setConvertError(result.error || "Araç kabulüne çevrilemedi")
      }
    } catch {
      setConvertError("Bir hata oluştu")
    } finally {
      setConverting(false)
    }
  }

  const reminderInfo = REMINDER_STATUS[appointment.reminderStatus as keyof typeof REMINDER_STATUS]

  return (
    <div className="space-y-5 sm:space-y-6">
      {(statusUpdateError || convertError) && (
        <Alert variant="destructive">
          <Info />
          <AlertDescription>{statusUpdateError || convertError}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <AppointmentStatusBadge status={appointment.status} size="md" />
        </div>
        <h2 className="text-xl font-bold text-foreground">
          {appointment.title || "Randevu Detayı"}
        </h2>
        <p className="text-sm text-muted-foreground flex items-center gap-1.5">
          <CalendarClock className="size-4" />
          {formatDateTime(appointment.appointmentAt)}
          {appointment.estimatedDurationMinutes && (
            <> • Yaklaşık {appointment.estimatedDurationMinutes} dk</>
          )}
        </p>
      </div>

      {!isTerminal && transitions.length > 0 && (
        <DetailPanel title="Durumu Güncelle">
          <DetailBlock>
            <form action={handleStatusUpdate} className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-40">
                <Label htmlFor="status-select" className="mb-1 block">Durum</Label>
                <input type="hidden" name="status" value={selectedStatus} />
                <Select
                  value={selectedStatus}
                  onValueChange={(v) => setSelectedStatus(v)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Durum seçin" />
                  </SelectTrigger>
                  <SelectContent>
                    {transitions.map((key) => {
                      const info = APPOINTMENT_STATUS[key]
                      return (
                        <SelectItem key={key} value={key}>
                          {info?.label || key}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              </div>
              <SubmitButton label="Güncelle" loading={statusUpdating} />
            </form>
          </DetailBlock>
        </DetailPanel>
      )}

      <div className="grid grid-cols-1 gap-7 lg:grid-cols-3 lg:gap-x-6">
        <div className="flex min-w-0 flex-col gap-7 lg:col-span-2">
          <DetailPanel
            title="Müşteri"
            aside={<DetailPanelLink href={`/customers/${appointment.customer.id}`}>Müşteri Detayı</DetailPanelLink>}
          >
            <DetailField label="Ad">{customerDisplayName(appointment.customer)}</DetailField>
            <DetailField label="Telefon">
              <Button asChild variant="link" size="inline">
                <a href={`tel:${appointment.customer.phone}`}>{appointment.customer.phone}</a>
              </Button>
            </DetailField>
          </DetailPanel>

          {appointment.vehicle && (
            <DetailPanel title="Araç">
              <DetailItem
                href={`/vehicles/${appointment.vehicle.id}`}
                start={<Plate plate={appointment.vehicle.plate} size="sm" />}
                title={`${appointment.vehicle.brand} ${appointment.vehicle.model}`}
              />
            </DetailPanel>
          )}

          {appointment.customerRequest && (
            <DetailPanel title="Müşteri Talebi">
              <DetailBlock>
                <p className="whitespace-pre-wrap text-[15px] text-foreground">{appointment.customerRequest}</p>
              </DetailBlock>
            </DetailPanel>
          )}

          {appointment.internalNote && (
            <DetailPanel title="İç Not">
              <DetailBlock>
                <p className="whitespace-pre-wrap text-[15px] text-foreground">{appointment.internalNote}</p>
                <p className="mt-1 text-xs text-muted-foreground italic">Bu not müşteriye gösterilmez</p>
              </DetailBlock>
            </DetailPanel>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-7 lg:col-span-1">
          <DetailPanel title="Randevu Bilgileri">
            <DetailField label="Randevu No">
              <span className="font-mono text-xs">{appointment.appointmentNo}</span>
            </DetailField>
            <DetailField label="Oluşturulma">{formatDateTime(appointment.createdAt)}</DetailField>
            <DetailField label="Süre">
              {appointment.estimatedDurationMinutes ? `${appointment.estimatedDurationMinutes} dk` : "—"}
            </DetailField>
            <DetailField label="Durum">
              <AppointmentStatusBadge status={appointment.status} size="md" />
            </DetailField>
            <DetailField label="Hatırlatma">
              <StatusPill label={reminderInfo?.label || appointment.reminderStatus} tone={reminderInfo?.tone} size="md" />
            </DetailField>
            <DetailBlock>
              <p className="text-xs text-muted-foreground">
                Hatırlatma entegrasyonu yakında. Bu sürümde gerçek SMS/WhatsApp gönderimi yapılmaz.
              </p>
            </DetailBlock>
          </DetailPanel>

          <DetailPanel title="İşlemler" bare>
            <div className="space-y-2.5">
              {!isTerminal && (
                <Button
                  onClick={handleConvert}
                  disabled={converting}
                  variant="foreground"
                  className="w-full"
                >
                  {converting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Wrench className="size-4" />
                  )}
                  Randevuyu Araç Kabulüne Çevir
                </Button>
              )}

              {isConverted && appointment.convertedServiceOrder && (
                <Button variant="outline" size="sm" className="w-full" asChild>
                  <Link href={`/orders/${appointment.convertedServiceOrder.id}`}>
                    <Wrench className="size-4" />
                    Araç Kabulüne Git
                    {appointment.convertedServiceOrder.workOrderNo && (
                      <span className="font-mono text-xs">({appointment.convertedServiceOrder.workOrderNo})</span>
                    )}
                  </Link>
                </Button>
              )}

              {!isCancelled && !isConverted && (
                <form action={handleStatusUpdate}>
                  <input type="hidden" name="appointmentId" value={appointment.id} />
                  <input type="hidden" name="status" value="cancelled" />
                  <Button
                    type="submit"
                    variant="destructive-outline"
                    size="compact"
                    className="w-full"
                  >
                    <XCircle className="size-4" />
                    Randevuyu İptal Et
                  </Button>
                </form>
              )}

              <Button variant="whatsapp"
                type="button"
                size="lg"
                className="w-full"
                onClick={() => {
                  const text = `Merhaba ${customerDisplayName(appointment.customer)}, randevu bilgileriniz: ${appointment.appointmentNo} - ${formatDateTime(appointment.appointmentAt)}`
                  window.open(
                    `https://wa.me/${appointment.customer.phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`,
                    "_blank"
                  )
                }}
              >
                <Share2 className="size-4" />
                WhatsApp ile Paylaş
              </Button>
            </div>
          </DetailPanel>
        </div>
      </div>
    </div>
  )
}
