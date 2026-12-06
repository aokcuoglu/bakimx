"use client"

import { StatusPill } from "@/components/shared/status-badge"
import Link from "next/link"
import { useMemo, useState, type ReactNode } from "react"
import { Mail, Phone, MapPin, AlertTriangle, Pencil, Plus, Wrench, Merge } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DetailBlock,
  DetailEmpty,
  DetailField,
  DetailItem,
  DetailPanel,
  DetailPanelLink,
  DetailPill,
} from "@/components/shared/detail-surface"
import { StatusBadge } from "@/components/shared/status-badge"
import { Plate } from "@/components/shared/plate"
import { ReminderStatusBadge, ReminderTypeBadge } from "@/components/reminders/reminder-status-badge"
import { CustomerTypeBadge, CustomerTagBadge, PriceGroupBadge } from "@/components/customers/customer-badges"
import { CustomerCreateForm, type CustomerFormInitial } from "@/components/customers/customer-create-form"
import { DeleteCustomerButton } from "@/components/customers/delete-customer-button"
import { MergeCustomerDialog } from "@/components/customers/merge-customer-dialog"
import { useReturnFocus } from "@/hooks/use-return-focus"
import { DetailHeader, DetailHeaderLink, type DetailHeaderAction } from "@/components/shared/detail-header"
import { formatTRY } from "@/lib/format"
import { bpsToPercent } from "@/lib/money"
import { formatDate, formatDateTime } from "@/lib/utils-client"
import { INTAKE_STATUS, CUSTOMER_SOURCES } from "@/lib/constants"
import { summarizeCustomerOrders } from "@/lib/customer-totals"
import type { ReminderRow } from "@/lib/reminders/queries"
import { newIntakeHref } from "@/lib/intake/entry-links"
import styles from "./customer-detail.module.css"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"

type Vehicle = {
  id: string
  plate: string
  brand: string
  model: string
  modelYear: number | null
  mileage: number | null
  vin: string | null
}

type Intake = {
  id: string
  status: string
  createdAt: string
  customerComplaint: string
  vehicle: { id: string; plate: string; brand: string; model: string }
  order: {
    id: string
    workOrderNo: string | null
    status: string
    paymentStatus: string
    estimatedDeliveryAt: string | null
    grandTotal: number
    collections?: Array<{
      id: string
      amount: number
      method: string
      paymentDate: string
      referenceNo: string | null
      note: string | null
    }>
  } | null
}

type CollectionRow = {
  id: string
  amount: number
  method: string
  paymentDate: string
  referenceNo: string | null
  note: string | null
  serviceOrderId: string | null
}

type CustomerDetailData = Omit<CustomerFormInitial, "whatsappConsent" | "smsConsent" | "emailConsent"> & {
  id: string
  createdAt: string
  updatedAt: string
  whatsappConsent: boolean
  smsConsent: boolean
  emailConsent: boolean
}

export function CustomerDetail({
  customer,
  vehicles,
  intakes,
  reminders = [],
  collections = [],
  showEditInitially = false,
  canMerge = false,
  canCashbox = false,
}: {
  customer: CustomerDetailData
  vehicles: Vehicle[]
  intakes: Intake[]
  reminders?: ReminderRow[]
  collections?: CollectionRow[]
  showEditInitially?: boolean
  /** `records.manage`: ⋯ menüsünde "Başka müşteriyle birleştir" (#1237). */
  canMerge?: boolean
  /** `cashbox.manage`: "Tahsilat Ekle" bağlantısı (#1488). */
  canCashbox?: boolean
}) {
  const [editing, setEditing] = useState<boolean>(!!showEditInitially)
  const [merging, setMerging] = useState(false)
  // Birleştirme penceresi tetikleyicisiz açılır: kapanınca odak başlıktaki ⋯'ye döner.
  const { remember: rememberFocus, onCloseAutoFocus: returnFocusOnClose } = useReturnFocus()

  const displayName = useMemo(() => {
    if (customer.type === "corporate") return customer.companyName || "Kurumsal Müşteri"
    return customer.fullName || [customer.firstName, customer.lastName].filter(Boolean).join(" ") || "Müşteri"
  }, [customer])

  const balance = useMemo(() => {
    const orders: Array<{
      status: import("@prisma/client").OrderStatus
      paymentStatus: import("@prisma/client").PaymentStatus
      items: { totalPrice: number; unitPrice: null; quantity: number }[]
    }> = intakes
      .map((i) => i.order)
      .filter((o): o is NonNullable<typeof o> => o != null)
      .map((o) => ({
        status: o.status as import("@prisma/client").OrderStatus,
        paymentStatus: o.paymentStatus as import("@prisma/client").PaymentStatus,
        items: [{ totalPrice: o.grandTotal, unitPrice: null, quantity: 1 }],
      }))
    const last = intakes[0]?.createdAt ? new Date(intakes[0].createdAt) : null
    return summarizeCustomerOrders(orders, last || new Date(customer.createdAt))
  }, [intakes, customer.createdAt])

  const totalPaidFromCollections = useMemo(() => {
    return collections.reduce((sum, c) => sum + c.amount, 0)
  }, [collections])

  // Tek birincil eylem + ⋯ (#1365). Yetkiyle gizlenen eylem diziye hiç girmez.
  const headerActions: DetailHeaderAction[] = [
    {
      key: "new-intake",
      label: "Yeni Araç Kabul",
      tone: "primary",
      icon: Wrench,
      href: newIntakeHref({ customerId: customer.id, back: `/customers/${customer.id}` }),
    },
    { key: "edit", label: "Düzenle", tone: "secondary", icon: Pencil, onClick: () => setEditing(true) },
  ]
  if (canMerge) {
    headerActions.push({
      key: "merge",
      label: "Başka müşteriyle birleştir",
      tone: "secondary",
      icon: Merge,
      onClick: () => setMerging(true),
    })
  }

  const orderIntakes = intakes.filter((i) => i.order)
  const otherIntakes = intakes.filter((i) => !i.order)

  if (editing) {
    return (
      <section aria-labelledby="customer-edit-title">
        <h2 id="customer-edit-title" className={styles.editTitle}>Müşteri bilgilerini düzenle</h2>
        <CustomerCreateForm mode="edit" initial={customer} onCancel={() => setEditing(false)} />
      </section>
    )
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      <DetailHeader
        surface="card"
        leading={
          <div className="flex flex-wrap items-center gap-2">
            <CustomerTypeBadge type={customer.type || "individual"} />
            {customer.tag ? <CustomerTagBadge tag={customer.tag} /> : null}
          </div>
        }
        meta={
          <>
            <DetailHeaderLink href={`tel:${customer.phone}`} icon={Phone}>
              {customer.phone}
            </DetailHeaderLink>
            {customer.email ? (
              <DetailHeaderLink href={`mailto:${customer.email}`} icon={Mail}>
                {customer.email}
              </DetailHeaderLink>
            ) : null}
            {customer.city ? (
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin className="size-4 shrink-0" />
                <span className="min-w-0 break-words">
                  {customer.city}
                  {customer.district ? ` / ${customer.district}` : ""}
                </span>
              </span>
            ) : null}
          </>
        }
        actions={headerActions}
        rememberOpener={rememberFocus}
      />
      {customer.riskNote ? (
        <Alert variant="destructive" role="status">
          <AlertTriangle />
          <AlertTitle>Risk / Uyarı Notu</AlertTitle>
          <AlertDescription>{customer.riskNote}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-7 lg:grid-cols-3 lg:gap-x-6">
        <div className="flex min-w-0 flex-col gap-7 lg:col-span-2">
          <BalancePanel balance={balance} totalPaid={totalPaidFromCollections} customerId={customer.id} canCashbox={canCashbox} />

          <DetailPanel
            title="Araçlar"
            count={vehicles.length}
            aside={
              <DetailPanelLink href={`/vehicles/new?customerId=${customer.id}`} icon={Plus}>
                Araç Ekle
              </DetailPanelLink>
            }
          >
            {vehicles.length === 0 ? (
              <DetailEmpty>
                Henüz araç kaydı yok.{" "}
                <Button asChild variant="link" size="inline">
                  <Link href={`/vehicles/new?customerId=${customer.id}`}>Araç ekle</Link>
                </Button>
              </DetailEmpty>
            ) : (
              vehicles.map((v) => (
                <DetailItem
                  key={v.id}
                  href={`/vehicles/${v.id}`}
                  start={<Plate plate={v.plate} size="sm" />}
                  title={`${v.brand} ${v.model}`}
                  sub={[
                    v.modelYear ? String(v.modelYear) : null,
                    v.mileage ? `${v.mileage.toLocaleString("tr-TR")} km` : null,
                    v.vin ? `Şase: ${v.vin}` : "Şase girilmemiş",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                />
              ))
            )}
          </DetailPanel>

          <DetailPanel title="Araç Kabulleri" count={orderIntakes.length}>
            {orderIntakes.length === 0 ? (
              <DetailEmpty>
                Henüz araç kabulü yok.{" "}
                <Button asChild variant="link" size="inline">
                  <Link href={newIntakeHref({ customerId: customer.id, back: `/customers/${customer.id}` })}>
                    Yeni Araç Kabul
                  </Link>
                </Button>
              </DetailEmpty>
            ) : (
              orderIntakes.map((i) =>
                i.order ? (
                  <DetailItem
                    key={i.id}
                    href={`/orders/${i.order.id}`}
                    start={<Plate plate={i.vehicle.plate} size="sm" />}
                    title={`${i.vehicle.brand} ${i.vehicle.model}`}
                    sub={
                      <span className="block truncate">
                        {[i.order.workOrderNo || "—", i.customerComplaint].filter(Boolean).join(" · ")}
                      </span>
                    }
                    meta={
                      <RowMeta
                        badge={<StatusBadge status={i.order.status} />}
                        text={[
                          i.order.grandTotal > 0 ? formatTRY(i.order.grandTotal) : null,
                          i.order.estimatedDeliveryAt ? `Tahmini: ${formatDate(i.order.estimatedDeliveryAt)}` : null,
                        ]}
                      />
                    }
                  />
                ) : null,
              )
            )}
          </DetailPanel>

          <DetailPanel
            title="Bakım Hatırlatmaları"
            count={reminders.length}
            aside={
              <DetailPanelLink href={`/reminders/new?customerId=${customer.id}`} icon={Plus}>
                Yeni Hatırlatma
              </DetailPanelLink>
            }
          >
            {reminders.length === 0 ? (
              <DetailEmpty>
                Henüz bakım hatırlatması yok.{" "}
                <Button asChild variant="link" size="inline">
                  <Link href={`/reminders/new?customerId=${customer.id}`}>Yeni hatırlatma oluştur</Link>
                </Button>
              </DetailEmpty>
            ) : (
              reminders.map((r) => (
                <DetailItem
                  key={r.id}
                  href={`/reminders/${r.id}`}
                  start={<Plate plate={r.vehicle.plate} size="sm" />}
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

          {otherIntakes.length > 0 ? (
            <DetailPanel title="Araç Kabul Oluşmamış Kayıtlar" count={otherIntakes.length}>
              {otherIntakes.map((i) => {
                const intakeStatus = INTAKE_STATUS[i.status as keyof typeof INTAKE_STATUS]
                return (
                  <DetailItem
                    key={i.id}
                    start={<Plate plate={i.vehicle.plate} size="sm" />}
                    title={i.customerComplaint || "Şikayet girilmedi"}
                    meta={
                      <RowMeta
                        badge={<StatusPill label={intakeStatus?.label || i.status} tone={intakeStatus?.tone} />}
                        text={[formatDate(i.createdAt)]}
                      />
                    }
                  />
                )
              })}
            </DetailPanel>
          ) : null}

          {customer.notes ? (
            <DetailPanel title="Müşteri Notu">
              <DetailBlock>
                <p className="whitespace-pre-wrap text-[15px] leading-5 text-foreground">{customer.notes}</p>
              </DetailBlock>
            </DetailPanel>
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-col gap-7">
          <DetailPanel title="Müşteri Özeti">
            <DetailField label="Tip">{customer.type === "corporate" ? "Kurumsal" : "Bireysel"}</DetailField>
            {customer.companyName ? <DetailField label="Şirket">{customer.companyName}</DetailField> : null}
            {customer.contactName ? <DetailField label="Yetkili">{customer.contactName}</DetailField> : null}
            {customer.tag ? (
              <DetailField label="Etiket">
                <CustomerTagBadge tag={customer.tag} />
              </DetailField>
            ) : null}
            {customer.source ? (
              <DetailField label="Kaynak">
                {CUSTOMER_SOURCES[customer.source as keyof typeof CUSTOMER_SOURCES]?.label || customer.source}
              </DetailField>
            ) : null}
            {customer.priceGroup ? (
              <DetailField label="Fiyat Grubu">
                <span className="inline-flex flex-wrap items-center justify-end gap-2">
                  <PriceGroupBadge group={customer.priceGroup} />
                  {customer.discountRate ? (
                    <span className="font-normal text-muted-foreground">%{bpsToPercent(customer.discountRate)} iskonto</span>
                  ) : null}
                </span>
              </DetailField>
            ) : null}
            <DetailField label="Kayıt Tarihi">{formatDate(customer.createdAt)}</DetailField>
            <DetailField label="Son Güncelleme">{formatDateTime(customer.updatedAt)}</DetailField>
          </DetailPanel>

          <DetailPanel title="İletişim İzinleri">
            <DetailField label="WhatsApp izni">
              <ConsentPill granted={customer.whatsappConsent} />
            </DetailField>
            <DetailField label="SMS izni">
              <ConsentPill granted={customer.smsConsent} />
            </DetailField>
            <DetailField label="E-posta izni">
              <ConsentPill granted={customer.emailConsent} />
            </DetailField>
            <DetailField label="KVKK Onay Tarihi">
              {customer.kvkkApprovedAt ? formatDate(customer.kvkkApprovedAt) : "Kayıt yok"}
            </DetailField>
          </DetailPanel>

          {(customer.identityNumber || customer.taxNumber || customer.taxOffice || customer.city || customer.address) ? (
            <DetailPanel title="Vergi / Adres">
              {customer.identityNumber ? <DetailField label="TC Kimlik No">{customer.identityNumber}</DetailField> : null}
              {customer.taxNumber ? <DetailField label="Vergi No">{customer.taxNumber}</DetailField> : null}
              {customer.taxOffice ? <DetailField label="Vergi Dairesi">{customer.taxOffice}</DetailField> : null}
              {customer.city ? (
                <DetailField label="Adres">
                  {[customer.district, customer.city].filter(Boolean).join(" / ") + (customer.address ? ` — ${customer.address}` : "")}
                </DetailField>
              ) : null}
            </DetailPanel>
          ) : null}

          <Alert variant="destructive" role="group" className="space-y-2 p-3">
            <AlertTitle>Tehlikeli Bölge</AlertTitle>
            <AlertDescription className="text-xs">
              Müşteriyi silmek ilişkili araç ve araç kabul kayıtlarını otomatik silmez. Önce ilişkili kayıtları silmeniz gerekir.
              {canMerge
                ? " Aynı müşteri için ikinci bir kayıt açıldıysa silmek yerine ⋯ menüsündeki “Başka müşteriyle birleştir” seçeneğini kullanın; kayıtlar taşınır."
                : null}
            </AlertDescription>
            <DeleteCustomerButton
              customerId={customer.id}
              customerLabel={displayName}
              variant="destructive"
              size="sm"
            />
          </Alert>
        </aside>
      </div>
      {canMerge ? (
        <MergeCustomerDialog
          open={merging}
          onOpenChange={setMerging}
          onCloseAutoFocus={returnFocusOnClose}
          customer={{ id: customer.id, label: displayName, phone: customer.phone || "" }}
        />
      ) : null}
    </div>
  )
}

function BalancePanel({ balance, totalPaid, customerId, canCashbox }: { balance: ReturnType<typeof summarizeCustomerOrders>; totalPaid: number; customerId: string; canCashbox: boolean }) {
  const actualRemaining = Math.max(0, balance.grandTotal - totalPaid)
  return (
    <DetailPanel
      title="Bakiye Özeti"
      aside={
        canCashbox ? (
          <DetailPanelLink href={`/cashbox/payments/new?customerId=${customerId}`} icon={Plus}>
            Tahsilat Ekle
          </DetailPanelLink>
        ) : undefined
      }
    >
      <DetailField label="Araç Kabul">{balance.ordersCount}</DetailField>
      <DetailField label="Genel Toplam">{balance.grandTotal > 0 ? formatTRY(balance.grandTotal) : "—"}</DetailField>
      <DetailField label="Tahsil Edilen">{totalPaid > 0 ? formatTRY(totalPaid) : "—"}</DetailField>
      <DetailField label="Kalan Bakiye">
        <span className={actualRemaining > 0 ? "text-destructive-strong" : undefined}>{formatTRY(actualRemaining)}</span>
      </DetailField>
      {/* Başlıkta iki bağlantı telefonda sığmıyor (dokunma katmanları çakışırdı): liste kartın son satırı. */}
      {canCashbox && (
        <DetailItem href="/customers/balances" title="Bakiye listesi" sub="Tüm müşterilerin açık bakiyeleri" />
      )}
    </DetailPanel>
  )
}

function ConsentPill({ granted }: { granted: boolean }) {
  return <DetailPill tone={granted ? "success" : "neutral"}>{granted ? "Var" : "Yok"}</DetailPill>
}

/**
 * Liste satırının zaman satırı: durum rozeti + metin. Rozet satırın sonundayken
 * telefonda (390 px) başlık sütunu ~80 px'e iniyor, metin sözcük ortasından kırılıyordu.
 */
function RowMeta({ badge, text }: { badge: ReactNode; text: Array<string | null> }) {
  const line = text.filter(Boolean).join(" · ")
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
      {badge}
      {line ? <span>{line}</span> : null}
    </span>
  )
}
