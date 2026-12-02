"use client"

import { StatusPill } from "@/components/shared/status-badge"
import Link from "next/link"
import { useMemo, useState } from "react"
import {
  Building2,
  Car as CarIcon,
  ClipboardList,
  Mail,
  Phone,
  MapPin,
  MessageCircle,
  Smartphone,
  ShieldCheck,
  AlertTriangle,
  Pencil,
  Plus,
  Wrench,
  Wallet,
  FileText,
  X,
  Check,
  ChevronRight,
  Hash,
  ExternalLink,
  BellRing,
  Calendar,
  Gauge,
  Merge,
  MoreHorizontal,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { StatusBadge } from "@/components/shared/status-badge"
import { Plate } from "@/components/shared/plate"
import { ReminderStatusBadge, ReminderTypeBadge } from "@/components/reminders/reminder-status-badge"
import { CustomerTypeBadge, CustomerTagBadge, PriceGroupBadge } from "@/components/customers/customer-badges"
import { CustomerCreateForm, type CustomerFormInitial } from "@/components/customers/customer-create-form"
import { DeleteCustomerButton } from "@/components/customers/delete-customer-button"
import { MergeCustomerDialog } from "@/components/customers/merge-customer-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { formatTRY } from "@/lib/format"
import { bpsToPercent } from "@/lib/money"
import { formatDate, formatDateTime } from "@/lib/utils-client"
import { INTAKE_STATUS, CUSTOMER_SOURCES } from "@/lib/constants"
import { summarizeCustomerOrders } from "@/lib/customer-totals"
import { cn } from "@/lib/utils"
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
}: {
  customer: CustomerDetailData
  vehicles: Vehicle[]
  intakes: Intake[]
  reminders?: ReminderRow[]
  collections?: CollectionRow[]
  showEditInitially?: boolean
  /** `records.manage`: ⋯ menüsünde "Başka müşteriyle birleştir" (#1237). */
  canMerge?: boolean
}) {
  const [editing, setEditing] = useState<boolean>(!!showEditInitially)
  const [merging, setMerging] = useState(false)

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
      <header className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-12 rounded-full bg-muted text-muted-foreground flex items-center justify-center text-lg font-semibold shrink-0">
              {customer.type === "corporate" ? <Building2 className="size-5" /> : initials(displayName)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <CustomerTypeBadge type={customer.type || "individual"} />
                {customer.tag ? <CustomerTagBadge tag={customer.tag} /> : null}
              </div>
              <div className="mt-1 flex items-center gap-3 text-xs sm:text-sm text-muted-foreground flex-wrap">
                <a href={`tel:${customer.phone}`} className="inline-flex items-center gap-1 hover:text-primary">
                  <Phone className="size-3.5" />
                  {customer.phone}
                </a>
                {customer.email ? (
                  <a href={`mailto:${customer.email}`} className="inline-flex items-center gap-1 hover:text-primary truncate">
                    <Mail className="size-3.5" />
                    {customer.email}
                  </a>
                ) : null}
                {customer.city ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3.5" />
                    {customer.city}
                    {customer.district ? ` / ${customer.district}` : ""}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
             <Button variant="outline" size="sm" asChild>
               <Link href={newIntakeHref({ customerId: customer.id, back: `/customers/${customer.id}` })}>
                 <Wrench className="size-4" />
                 Yeni Araç Kabul
               </Link>
             </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditing(true)}
            >
              <Pencil className="size-4" />
              Düzenle
            </Button>
            {canMerge ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" size="icon-sm" aria-label="Diğer işlemler">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setMerging(true)}>
                    <Merge />
                    Başka müşteriyle birleştir
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>
        {customer.riskNote ? (
          <Alert variant="destructive" className="mt-3" role="status">
            <AlertTriangle />
            <AlertTitle>Risk / Uyarı Notu</AlertTitle>
            <AlertDescription>{customer.riskNote}</AlertDescription>
          </Alert>
        ) : null}
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <BalanceCard balance={balance} totalPaid={totalPaidFromCollections} customerId={customer.id} />

          <SectionCard
            title="Araçlar"
            icon={CarIcon}
            count={vehicles.length}
            action={
              <Link
                href={`/vehicles/new?customerId=${customer.id}`}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary"
              >
                <Plus className="size-3.5" />
                Araç Ekle
              </Link>
            }
          >
            {vehicles.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <CarIcon className="size-10 mx-auto mb-2 text-muted-foreground/50" />
                <p className="text-sm">Henüz araç kaydı yok</p>
                <Link
                  href={`/vehicles/new?customerId=${customer.id}`}
                  className="inline-flex items-center gap-1.5 mt-2 text-sm text-primary hover:text-primary font-medium"
                >
                  <Plus className="size-3.5" />
                  Araç ekle
                </Link>
              </div>
            ) : (
              <ul className="divide-y divide-border -mx-4 sm:-mx-5">
                {vehicles.map((v) => (
                  <li key={v.id}>
                    <Link
                      href={`/vehicles/${v.id}`}
                      className="flex items-center gap-3 px-4 sm:px-5 py-3 hover:bg-muted transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Plate plate={v.plate} />
                          <span className="text-sm font-medium text-foreground truncate">
                            {v.brand} {v.model}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          {v.modelYear ? `${v.modelYear} • ` : ""}
                          {v.mileage ? `${v.mileage.toLocaleString("tr-TR")} km • ` : ""}
                          {v.vin ? `Şase: ${v.vin}` : "Şase girilmemiş"}
                        </p>
                      </div>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard
            title="Araç Kabulleri"
            icon={Wrench}
            count={orderIntakes.length}
          >
            {orderIntakes.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Wrench className="size-10 mx-auto mb-2 text-muted-foreground/50" />
                <p className="text-sm">Henüz araç kabulü yok</p>
                <Link
                  href={newIntakeHref({ customerId: customer.id, back: `/customers/${customer.id}` })}
                  className="inline-flex items-center gap-1.5 mt-2 text-sm text-primary hover:text-primary font-medium"
                >
                  <Plus className="size-3.5" />
                  Yeni Araç Kabul
                </Link>
              </div>
            ) : (
              <ul className="divide-y divide-border -mx-4 sm:-mx-5">
                {orderIntakes.map((i) =>
                  i.order ? (
                    <li key={i.id}>
                      <Link
                        href={`/orders/${i.order.id}`}
                        className="flex items-center gap-3 px-4 sm:px-5 py-3 hover:bg-muted transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-mono font-semibold text-muted-foreground">
                              {i.order.workOrderNo || "—"}
                            </span>
                            <Plate plate={i.vehicle.plate} />
                            <StatusBadge status={i.order.status} />
                          </div>
                          <p className="text-xs text-muted-foreground mt-1">
                            {i.vehicle.brand} {i.vehicle.model} • {i.customerComplaint}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-semibold text-foreground">
                            {i.order.grandTotal > 0 ? formatTRY(i.order.grandTotal) : <span className="text-muted-foreground font-normal">—</span>}
                          </p>
                          {i.order.estimatedDeliveryAt ? (
                            <p className="text-[11px] text-muted-foreground">
                              Tahmini: {formatDate(i.order.estimatedDeliveryAt)}
                            </p>
                          ) : null}
                        </div>
                      </Link>
                    </li>
                  ) : null
                )}
              </ul>
            )}
          </SectionCard>

          <SectionCard
            title="Bakım Hatırlatmaları"
            icon={BellRing}
            count={reminders.length}
            action={
              <Link
                href={`/reminders/new?customerId=${customer.id}`}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary"
              >
                <Plus className="size-3.5" />
                Yeni Hatırlatma
              </Link>
            }
          >
            {reminders.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <BellRing className="size-10 mx-auto mb-2 text-muted-foreground/50" />
                <p className="text-sm">Henüz bakım hatırlatması yok</p>
                <Link
                  href={`/reminders/new?customerId=${customer.id}`}
                  className="inline-flex items-center gap-1.5 mt-2 text-sm text-primary hover:text-primary font-medium"
                >
                  <Plus className="size-3.5" />
                  Yeni hatırlatma oluştur
                </Link>
              </div>
            ) : (
              <ul className="divide-y divide-border -mx-4 sm:-mx-5">
                {reminders.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`/reminders/${r.id}`}
                      className="flex items-center gap-3 px-4 sm:px-5 py-3 hover:bg-muted transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Plate plate={r.vehicle.plate} />
                          <span className="text-sm font-medium text-foreground truncate">{r.title}</span>
                          <ReminderStatusBadge status={r.status} />
                          <ReminderTypeBadge type={r.type} />
                        </div>
                        <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1">
                          {r.dueDate ? (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="size-3" />
                              {formatDate(r.dueDate)}
                            </span>
                          ) : null}
                          {r.dueMileage ? (
                            <span className="inline-flex items-center gap-1">
                              <Gauge className="size-3" />
                              {r.dueMileage.toLocaleString("tr-TR")} km
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          {otherIntakes.length > 0 ? (
            <SectionCard title="Araç Kabul Oluşmamış Kayıtlar" icon={ClipboardList} count={otherIntakes.length}>
              <ul className="divide-y divide-border -mx-4 sm:-mx-5">
                {otherIntakes.map((i) => {
                  const intakeStatus = INTAKE_STATUS[i.status as keyof typeof INTAKE_STATUS]
                  return (
                    <li key={i.id}>
                      <div
                        className="flex items-center gap-3 px-4 sm:px-5 py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Plate plate={i.vehicle.plate} />
                            <StatusPill label={intakeStatus?.label || i.status} tone={intakeStatus?.tone} />
                          </div>
                          <p className="text-xs text-muted-foreground mt-1">{i.customerComplaint}</p>
                        </div>
                        <span className="text-xs text-muted-foreground">{formatDate(i.createdAt)}</span>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </SectionCard>
          ) : null}

          {customer.notes ? (
            <SectionCard title="Müşteri Notu" icon={FileText}>
              <p className="text-sm text-foreground whitespace-pre-wrap">{customer.notes}</p>
            </SectionCard>
          ) : null}
        </div>

        <aside className="space-y-5">
          <SectionCard title="Müşteri Özeti" icon={Hash}>
            <dl className="text-sm space-y-2.5">
              <DefinitionRow label="Tip" value={customer.type === "corporate" ? "Kurumsal" : "Bireysel"} />
              {customer.companyName ? (
                <DefinitionRow label="Şirket" value={customer.companyName} />
              ) : null}
              {customer.contactName ? (
                <DefinitionRow label="Yetkili" value={customer.contactName} />
              ) : null}
              {customer.tag ? <DefinitionRow label="Etiket" value={<CustomerTagBadge tag={customer.tag} />} /> : null}
              {customer.source ? (
                <DefinitionRow
                  label="Kaynak"
                  value={CUSTOMER_SOURCES[customer.source as keyof typeof CUSTOMER_SOURCES]?.label || customer.source}
                />
              ) : null}
              {customer.priceGroup ? (
                <DefinitionRow
                  label="Fiyat Grubu"
                  value={
                    <span className="inline-flex items-center gap-2">
                      <PriceGroupBadge group={customer.priceGroup} />
                      {customer.discountRate ? (
                        <span className="text-xs text-muted-foreground">%{bpsToPercent(customer.discountRate)} iskonto</span>
                      ) : null}
                    </span>
                  }
                />
              ) : null}
              <DefinitionRow label="Kayıt Tarihi" value={formatDate(customer.createdAt)} />
              <DefinitionRow label="Son Güncelleme" value={formatDateTime(customer.updatedAt)} />
            </dl>
          </SectionCard>

          <SectionCard title="İletişim İzinleri" icon={ShieldCheck}>
            <ul className="space-y-2 text-sm">
              <ConsentRow icon={<MessageCircle className="size-4 text-success-strong" />} label="WhatsApp izni" granted={customer.whatsappConsent} />
              <ConsentRow icon={<Smartphone className="size-4 text-primary" />} label="SMS izni" granted={customer.smsConsent} />
              <ConsentRow icon={<Mail className="size-4 text-primary" />} label="E-posta izni" granted={customer.emailConsent} />
              <li className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/60 px-3 py-2">
                <div className="flex items-center gap-2 text-foreground">
                  <ShieldCheck className="size-4 text-muted-foreground" />
                  <span>KVKK Onay Tarihi</span>
                </div>
                <span className="text-xs font-medium text-muted-foreground">
                  {customer.kvkkApprovedAt ? formatDate(customer.kvkkApprovedAt) : "Kayıt yok"}
                </span>
              </li>
            </ul>
          </SectionCard>

          {(customer.identityNumber || customer.taxNumber || customer.taxOffice || customer.city || customer.address) ? (
            <SectionCard title="Vergi / Adres" icon={MapPin}>
              <dl className="text-sm space-y-2.5">
                {customer.identityNumber ? (
                  <DefinitionRow label="TC Kimlik No" value={customer.identityNumber} />
                ) : null}
                {customer.taxNumber ? (
                  <DefinitionRow label="Vergi No" value={customer.taxNumber} />
                ) : null}
                {customer.taxOffice ? (
                  <DefinitionRow label="Vergi Dairesi" value={customer.taxOffice} />
                ) : null}
                {customer.city ? (
                  <DefinitionRow
                    label="Adres"
                    value={[customer.district, customer.city].filter(Boolean).join(" / ") + (customer.address ? ` — ${customer.address}` : "")}
                  />
                ) : null}
              </dl>
            </SectionCard>
          ) : null}

          <Alert variant="destructive" role="group" className="space-y-2 p-3">
            <AlertTitle className="text-xs uppercase tracking-wider">Tehlikeli Bölge</AlertTitle>
            <AlertDescription className="text-xs">
              Müşteriyi silmek ilişkili araç ve kabul/araç kabul kayıtlarını otomatik silmez. Önce ilişkili kayıtları silmeniz gerekir.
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
          customer={{ id: customer.id, label: displayName, phone: customer.phone || "" }}
        />
      ) : null}
    </div>
  )
}

function SectionCard({
  title,
  icon: Icon,
  count,
  action,
  children,
}: {
  title: string
  icon: React.ComponentType<{ className?: string }>
  count?: number
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Icon className="size-4 text-muted-foreground" />
          {title}
          {typeof count === "number" ? (
            <span className="text-xs text-muted-foreground font-normal">({count})</span>
          ) : null}
        </CardTitle>
        {action}
      </CardHeader>
      <CardContent className="pt-0">{children}</CardContent>
    </Card>
  )
}

function BalanceCard({ balance, totalPaid, customerId }: { balance: ReturnType<typeof summarizeCustomerOrders>; totalPaid: number; customerId: string }) {
  const actualRemaining = Math.max(0, balance.grandTotal - totalPaid)
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Wallet className="size-4 text-muted-foreground" />
          Bakiye Özeti
        </CardTitle>
        <div className="flex items-center gap-2">
          <Link
            href={`/cashbox/payments/new?customerId=${customerId}`}
            className="text-xs text-primary hover:text-primary font-medium inline-flex items-center gap-1"
          >
            <Plus className="size-3" />
            Tahsilat Ekle
          </Link>
          <Link
            href="/customers/balances"
            className="text-xs text-muted-foreground hover:text-foreground font-medium inline-flex items-center gap-1"
          >
            Bakiye listesi
            <ExternalLink className="size-3" />
          </Link>
        </div>
      </CardHeader>
      <CardContent className="pt-0 space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <Stat label="Araç Kabul" value={balance.ordersCount.toString()} accent="bg-muted text-foreground" />
          <Stat label="Genel Toplam" value={balance.grandTotal > 0 ? formatTRY(balance.grandTotal) : "—"} accent="bg-primary/10 text-foreground" />
          <Stat label="Tahsil Edilen" value={totalPaid > 0 ? formatTRY(totalPaid) : "—"} accent="bg-success/10 text-foreground" />
          <Stat
            label="Kalan Bakiye"
            value={actualRemaining > 0 ? formatTRY(actualRemaining) : formatTRY(0)}
            accent={actualRemaining > 0 ? "bg-destructive/10 text-foreground" : "bg-success/10 text-foreground"}
          />
        </div>
      </CardContent>
    </Card>
  )
}

function Stat({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div className={cn("rounded-md px-3 py-2.5 border border-border/60", accent)}>
      <p className="text-[11px] font-medium uppercase tracking-wider">{label}</p>
      <p className="text-base font-bold mt-0.5 truncate">{value}</p>
    </div>
  )
}

function DefinitionRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-xs text-muted-foreground shrink-0">{label}</dt>
      <dd className="text-sm text-foreground text-right break-words">{value}</dd>
    </div>
  )
}

function ConsentRow({ icon, label, granted }: { icon: React.ReactNode; label: string; granted: boolean }) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/60 px-3 py-2">
      <div className="flex items-center gap-2 text-foreground">
        {icon}
        <span>{label}</span>
      </div>
      <span
        className={cn(
          "inline-flex items-center gap-1 text-xs font-medium",
          granted ? "text-success-strong" : "text-muted-foreground"
        )}
      >
        {granted ? (
          <>
            <Check className="size-3.5" />
            Var
          </>
        ) : (
          <>
            <X className="size-3.5" />
            Yok
          </>
        )}
      </span>
    </li>
  )
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "?"
  )
}
