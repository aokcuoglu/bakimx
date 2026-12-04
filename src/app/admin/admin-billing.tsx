"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { toast } from "sonner"
import {
  Check,
  X,
  Loader2,
  Landmark,
  CreditCard,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  RefreshCw,
  ArrowUpRight,
  CalendarClock,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { confirmBillingOrder, cancelBillingOrder, retryStuckActivation } from "@/app/admin/actions"
import { planLabel } from "@/lib/plan"
import { formatTrDate, formatTrDateTime } from "@/lib/format-date"

/** Bir kartlı ödeme denemesinin (PaymentTransaction) admin'e görünen özeti —
 *  TAMI destek talebi için correlationId dahil. Kart verisi (PAN/CVV) asla
 *  yer almaz; maskedPan zaten yalnız maskeli. */
export interface AdminTxnRow {
  id: string
  status: string
  maskedPan: string | null
  cardBrand: string | null
  errorCode: string | null
  correlationId: string | null
  createdAt: string
}

export interface AdminOrderRow {
  id: string
  workshopId: string
  workshopName: string
  type: string
  planTier: string
  /** `describeBillingOrder` başlığı: paket adı ya da "Ek özellik: …" (#829). */
  orderLabel: string
  billingCycle: string
  amountLabel: string
  reference: string
  invoiceTitle: string | null
  taxNumber: string | null
  createdAt: string
  /** BillingMethod: "havale" | "manual" | "card". */
  method: string
  /** BillingOrderStatus — pendingOrders'ta hep "pending_payment", recentOrders'ta "confirmed"/"cancelled". */
  status: string
  confirmedByEmail: string | null
  periodEnd: string | null
  daysLeft: number | null
  /** En son deneme (varsa) — hızlı özet için. */
  lastTxn: AdminTxnRow | null
  /** Sipariş başına son 5 deneme — "Ödeme denemeleri" bölümü. */
  txnHistory: AdminTxnRow[]
}

/** callback_received durumunda takılı kalmış (para muhtemelen çekilmiş,
 *  aktivasyon tamamlanmamış) kart ödemesi — satın alma siparişi VEYA kart
 *  doğrulama denemesi olabilir (purpose ile ayırt edilir; doğrulamada
 *  billingOrderId/reference yoktur). */
export interface AdminStuckTxnRow {
  id: string
  purpose: "purchase" | "card_verification"
  billingOrderId: string | null
  workshopName: string
  reference: string | null
  providerOrderId: string
  amountLabel: string
  createdAt: string
}

export interface AdminSubRow {
  id: string
  name: string
  planTier: string
  billingCycle: string | null
  periodEnd: string | null
  daysLeft: number | null
}

const CYCLE_LABELS: Record<string, string> = { monthly: "Aylık", yearly: "Yıllık" }
const METHOD_LABELS: Record<string, string> = { card: "Kart", havale: "Havale", manual: "Manuel" }
const ORDER_STATUS_LABELS: Record<string, string> = {
  pending_payment: "Bekliyor",
  confirmed: "Onaylandı",
  cancelled: "İptal",
}
const TXN_STATUS_LABELS: Record<string, string> = {
  initiated: "Başlatıldı",
  callback_received: "Callback alındı",
  completed: "Tamamlandı",
  failed: "Başarısız",
  expired: "Süresi doldu",
}

export function AdminBilling({
  orders,
  recentOrders,
  stuckTransactions,
  subscriptions,
  revenue,
  canConfirm = false,
}: {
  orders: AdminOrderRow[]
  recentOrders: AdminOrderRow[]
  stuckTransactions: AdminStuckTxnRow[]
  subscriptions: AdminSubRow[]
  revenue: {
    activeCount: number
    mrrLabel: string
    addonMrrLabel: string
    addonMrrAfterCancellationsLabel: string | null
    monthLabel: string
    monthAddonLabel: string
    pendingCancellations: { entries: number; accounts: number; due: number }
  }
  /** `confirmBilling` yetkisi. Kapı sunucudadır; bu yalnız 404 üretecek
   *  düğmeleri yetkisiz role göstermemek içindir (BAK-93). */
  canConfirm?: boolean
}) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        <Stat label="Aktif abonelik" value={String(revenue.activeCount)} />
        <Stat label="Paket MRR" value={revenue.mrrLabel} />
        <Stat
          label="Ek özellik MRR"
          value={revenue.addonMrrLabel}
          hint={
            revenue.addonMrrAfterCancellationsLabel
              ? `İptaller sonrası: ${revenue.addonMrrAfterCancellationsLabel}`
              : undefined
          }
        />
        <Stat label="Bu ay tahsil" value={revenue.monthLabel} />
        <Stat label="Bu ay ek özellik" value={revenue.monthAddonLabel} />
        <Stat
          label="Bekleyen iptal"
          value={String(revenue.pendingCancellations.entries)}
          hint={`${revenue.pendingCancellations.accounts} hesap · ${revenue.pendingCancellations.due} vadesi geçmiş`}
          href="/admin/billing/cancellations"
        />
      </div>

      {canConfirm && <StuckTransactionsSection rows={stuckTransactions} />}

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-foreground">Bekleyen Ödemeler</h2>
        {orders.length === 0 ? (
          <p className="text-sm text-muted-foreground">Bekleyen ödeme yok.</p>
        ) : (
          orders.map((o) => <OrderRow key={o.id} o={o} canConfirm={canConfirm} />)
        )}
      </section>

      <RecentOrdersSection rows={recentOrders} />

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-foreground">Abonelikler</h2>
        {subscriptions.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aktif abonelik yok.</p>
        ) : (
          <div className="space-y-2">
            {subscriptions.map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-lg border bg-card px-4 py-2.5 text-sm">
                <span className="font-medium text-foreground">{s.name}</span>
                <span className="text-muted-foreground">
                  {planLabel(s.planTier)}
                  {s.billingCycle && ` · ${CYCLE_LABELS[s.billingCycle] ?? s.billingCycle}`}
                  {s.periodEnd && ` · bitiş ${s.periodEnd}`}
                  {s.daysLeft != null && (
                    <span className={cn("ml-2 font-medium", s.daysLeft <= 7 ? "text-warning-strong" : "text-foreground")}>{s.daysLeft} gün</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function Stat({ label, value, hint, href }: { label: string; value: string; hint?: string; href?: string }) {
  const body = (
    <>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 min-w-0 text-xl font-bold text-foreground tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </>
  )
  if (!href) return <div className="min-w-0 rounded-lg border bg-card p-4">{body}</div>
  // Sayı → süzülmüş liste (#1213): kutunun tamamı bağlantı.
  return (
    <Link
      href={href}
      className="block min-w-0 rounded-lg border bg-card p-4 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
    >
      {body}
    </Link>
  )
}

function MethodBadge({ method }: { method: string }) {
  const isCard = method === "card"
  return (
    <Badge variant="outline" className="gap-1 text-[11px]">
      {isCard ? <CreditCard className="size-3" /> : <Landmark className="size-3" />}
      {METHOD_LABELS[method] ?? method}
    </Badge>
  )
}

/** Kopyalanabilir küçük mono metin — TAMI destek talebi için correlationId/işlem no. */
function CopyMono({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(value).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }}
      variant="link"
      size="inline"
      aria-label="İşlem kimliğini kopyala"
      className="font-mono text-muted-foreground"
    >
      <span className="text-[11px]">{copied ? "Kopyalandı" : value}</span>
    </Button>
  )
}

/** Kartlı bir siparişin genişletilebilir deneme geçmişi — masaüstünde tablo,
 *  mobilde kart listesi (mevcut liste sayfalarındaki responsive desen). */
function PaymentAttempts({ txns }: { txns: AdminTxnRow[] }) {
  const [open, setOpen] = useState(false)
  if (txns.length === 0) return null

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="mt-2">
      <CollapsibleTrigger asChild>
        <Button type="button" variant="link" size="inline">
          {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          <span className="text-xs">Ödeme denemeleri ({txns.length})</span>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-2">
          <div className="hidden md:block rounded-lg border border-border bg-background overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-muted">
                  <th className="text-left px-3 py-2 font-semibold text-muted-foreground">Tarih</th>
                  <th className="text-left px-3 py-2 font-semibold text-muted-foreground">Durum</th>
                  <th className="text-left px-3 py-2 font-semibold text-muted-foreground">Kart</th>
                  <th className="text-left px-3 py-2 font-semibold text-muted-foreground">Hata</th>
                  <th className="text-left px-3 py-2 font-semibold text-muted-foreground">Correlation ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {txns.map((t) => (
                  <tr key={t.id}>
                    <td className="px-3 py-2 whitespace-nowrap">{formatTrDateTime(t.createdAt)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{TXN_STATUS_LABELS[t.status] ?? t.status}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {t.cardBrand ?? "—"}
                      {t.maskedPan ? ` · ${t.maskedPan}` : ""}
                    </td>
                    <td className="px-3 py-2">{t.errorCode ?? "—"}</td>
                    <td className="px-3 py-2">{t.correlationId ? <CopyMono value={t.correlationId} /> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="md:hidden space-y-2">
            {txns.map((t) => (
              <div key={t.id} className="rounded-lg border border-border bg-background p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-foreground">{TXN_STATUS_LABELS[t.status] ?? t.status}</span>
                  <span className="text-muted-foreground">{formatTrDateTime(t.createdAt)}</span>
                </div>
                {(t.cardBrand || t.maskedPan) && (
                  <p className="text-muted-foreground">
                    {t.cardBrand ?? ""}
                    {t.maskedPan ? ` · ${t.maskedPan}` : ""}
                  </p>
                )}
                {t.errorCode && <p className="text-destructive-strong">{t.errorCode}</p>}
                {t.correlationId && <CopyMono value={t.correlationId} />}
              </div>
            ))}
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Otomatik (kart) kaynağı ya da manuel onaylayan e-postası — yalnız
 *  onaylanmış siparişlerde anlamlı. */
function SourceBadge({ o }: { o: AdminOrderRow }) {
  if (o.status !== "confirmed") return null
  if (o.confirmedByEmail === "tami") {
    return <Badge className="text-[11px]">Otomatik (kart)</Badge>
  }
  if (o.confirmedByEmail) {
    return <span className="text-xs text-muted-foreground">Onaylayan: {o.confirmedByEmail}</span>
  }
  return null
}

function OrderRow({ o, canConfirm }: { o: AdminOrderRow; canConfirm: boolean }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState("")
  const isCard = o.method === "card"
  function run(fn: () => Promise<{ ok: boolean; error?: string }>, successMessage: string) {
    setError("")
    startTransition(async () => {
      const res = await fn()
      if (!res.ok) {
        const message = res.error || "İşlem başarısız"
        setError(message)
        toast.error(message)
      } else {
        toast.success(successMessage)
      }
    })
  }
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 text-sm">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-foreground">{o.workshopName}</span>
            <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px]">{o.orderLabel} · {CYCLE_LABELS[o.billingCycle] ?? o.billingCycle}</span>
            <MethodBadge method={o.method} />
            <span className="font-semibold text-foreground">{o.amountLabel}</span>
          </div>
          <p className="text-muted-foreground mt-1 inline-flex items-center gap-1">
            <Landmark className="size-3.5" /> Referans: <span className="font-mono text-foreground">{o.reference}</span>
          </p>
          <p className="text-muted-foreground">{o.invoiceTitle ?? "—"}{o.taxNumber ? ` · VKN ${o.taxNumber}` : ""}</p>
          {isCard && <PaymentAttempts txns={o.txnHistory} />}
          {error && <p className="text-destructive-strong mt-1">{error}</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          {/* Kartlı akış otomatik — yanlışlıkla elle onaylanıp çifte aktivasyona
              yol açmasın diye kartlı bekleyen siparişte confirm butonu YOK. */}
          {canConfirm && !isCard && (
            <Button variant="foreground" type="button" disabled={pending} onClick={() => run(() => confirmBillingOrder(o.id), "Ödeme onaylandı")} size="sm">
              <Check className="size-3.5" /> Havale alındı
            </Button>
          )}
          {canConfirm && (
            <Button type="button" disabled={pending} onClick={() => run(() => cancelBillingOrder(o.id), "Sipariş iptal edildi")} variant="outline" size="sm">
              <X className="size-3.5" /> İptal
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

function StuckTransactionsSection({ rows }: { rows: AdminStuckTxnRow[] }) {
  if (rows.length === 0) return null
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold text-destructive-strong flex items-center gap-2">
        <AlertTriangle className="size-5" /> Takılı Ödemeler
      </h2>
      <p className="text-sm text-muted-foreground">
        Banka tarafında çekim tamamlanmış olabilir ama plan aktivasyonu tamamlanmadı. Kontrol edip tekrar deneyin.
      </p>
      <div className="space-y-2">
        {rows.map((r) => (
          <StuckTxnRow key={r.id} r={r} />
        ))}
      </div>
    </section>
  )
}

function StuckTxnRow({ r }: { r: AdminStuckTxnRow }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)

  function retry() {
    setError("")
    startTransition(async () => {
      const res = await retryStuckActivation(r.id)
      if (!res.ok) {
        const message = res.error || "İşlem başarısız"
        setError(message)
        toast.error(message)
      } else {
        setDone(true)
        toast.success("Aktivasyon tamamlandı")
      }
    })
  }

  return (
    <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 text-sm">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-foreground">{r.workshopName}</span>
            <span className="font-semibold text-foreground">{r.amountLabel}</span>
            {r.purpose === "card_verification" && <Badge variant="outline" className="text-[11px]">Doğrulama</Badge>}
          </div>
          <p className="text-muted-foreground mt-1 flex flex-wrap items-center gap-1">
            {r.reference && (
              <>Referans: <span className="font-mono text-foreground">{r.reference}</span> ·{" "}</>
            )}
            İşlem: <CopyMono value={r.providerOrderId} />
          </p>
          <p className="text-muted-foreground">{formatTrDateTime(r.createdAt)} tarihinden beri &quot;callback_received&quot;</p>
          {error && <p className="text-destructive-strong mt-1">{error}</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          {done ? (
            <span className="text-sm font-medium text-success-strong">Aktivasyon tamamlandı</span>
          ) : (
            <Button variant="foreground" type="button" disabled={pending} onClick={retry} size="sm">
              <RefreshCw className="size-3.5" /> Aktivasyonu Tekrar Dene
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

function RecentOrdersSection({ rows }: { rows: AdminOrderRow[] }) {
  if (rows.length === 0) return null
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold text-foreground">Son Siparişler</h2>
      <div className="space-y-2">
        {rows.map((o) => (
          <RecentOrderRow key={o.id} o={o} />
        ))}
      </div>
    </section>
  )
}

function RecentOrderRow({ o }: { o: AdminOrderRow }) {
  const statusTone =
    o.status === "confirmed" ? "text-success-strong" : o.status === "cancelled" ? "text-muted-foreground" : "text-foreground"
  return (
    <Link
      href={`/admin/workshops/${o.workshopId}`}
      className="group block rounded-xl border bg-card p-4 transition-colors hover:bg-muted/60 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      aria-label={`${o.workshopName} iş yeri detayını aç`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground">{o.workshopName}</span>
            <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
              {o.orderLabel} · {CYCLE_LABELS[o.billingCycle] ?? o.billingCycle}
            </span>
            <Badge variant="outline" className={cn("text-[11px]", statusTone)}>
              {ORDER_STATUS_LABELS[o.status] ?? o.status}
            </Badge>
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Referans: <span className="font-mono text-foreground">{o.reference}</span>
          </p>
        </div>

        <div className="flex items-start justify-between gap-3 sm:block sm:text-right">
          <div className="rounded-md bg-primary/10 px-3 py-2 text-left sm:text-right">
            <p className="text-[11px] font-medium text-primary-strong">Tahsil edilen</p>
            <p className="text-xl font-bold tracking-tight text-primary-strong">{o.amountLabel}</p>
          </div>
          <ArrowUpRight className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-focus-visible:-translate-y-0.5 group-focus-visible:translate-x-0.5" />
        </div>
      </div>

      <div className="mt-4 grid gap-2 border-t pt-3 text-xs sm:grid-cols-3">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <MethodBadge method={o.method} />
          <span>{formatTrDate(o.createdAt)}</span>
        </div>
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <CalendarClock className="size-3.5" />
          {o.periodEnd ? (
            <span>
              Bitiş: {formatTrDate(o.periodEnd)}
              {o.daysLeft != null && ` · ${o.daysLeft} gün`}
            </span>
          ) : (
            <span>Abonelik dönemi yok</span>
          )}
        </div>
        <div className="text-muted-foreground sm:text-right"><SourceBadge o={o} /></div>
      </div>
    </Link>
  )
}
