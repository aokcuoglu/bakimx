import Link from "next/link"
import { Clock, Sparkles, PhoneIncoming, LifeBuoy, Building2, Landmark, ArrowRight } from "lucide-react"
import { can, getAdminContext } from "@/lib/admin"
import { getWorkshopSummary, getLeadRows, getBillingData, getAcquisitionSummary } from "@/app/admin/data"
import { ACQUISITION_SOURCE_LABELS } from "@/lib/acquisition-sources"
import { formatMinor } from "@/lib/billing/pricing"
import { HealthBand } from "@/app/admin/health/health-band"
import { ActiveImpersonations } from "@/app/admin/active-impersonations"

export const metadata = { title: "Genel Bakış · Yönetim" }

export const dynamic = "force-dynamic"

export default async function AdminHomePage() {
  const ctx = await getAdminContext()

  const [workshops, leads, billing, acquisition] = await Promise.all([
    getWorkshopSummary(),
    getLeadRows(),
    getBillingData(),
    getAcquisitionSummary(),
  ])

  const newDemoCount = leads.demoRows.filter((r) => r.status === "new").length
  const newSupportCount = leads.supportRows.filter((r) => r.status === "new").length

  const counters = [
    { icon: Clock, value: workshops.pending, label: "onay bekliyor", href: "/admin/workshops?approval=pending", tone: "text-warning-strong" },
    { icon: Sparkles, value: workshops.planRequests, label: "paket talebi", href: "/admin/workshops", tone: "text-primary" },
    { icon: Landmark, value: billing.orderRows.length, label: "bekleyen havale", href: "/admin/billing", tone: "text-primary" },
    { icon: Building2, value: workshops.total, label: "açık iş yeri", href: "/admin/workshops", tone: "text-muted-foreground" },
    { icon: Building2, value: workshops.closed, label: "kapalı şube", href: null, tone: "text-muted-foreground" },
    { icon: PhoneIncoming, value: newDemoCount, label: "yeni demo talebi", href: "/admin/leads", tone: "text-primary" },
    { icon: LifeBuoy, value: newSupportCount, label: "yeni destek talebi", href: "/admin/leads", tone: "text-primary" },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-page-title text-foreground">Genel Bakış</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Operasyonel durum ve dikkat gerektirenler.</p>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-foreground">Edinim özeti</h2>
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm"><thead><tr className="border-b text-left text-muted-foreground"><th className="p-3">Kaynak</th><th className="p-3">Atölye</th><th className="p-3">Aktif</th><th className="p-3">Satın almış</th><th className="p-3 text-right">Onaylı tahsilat</th></tr></thead><tbody>{acquisition.map((row) => <tr key={row.source} className="border-b last:border-0"><td className="p-3 font-medium">{ACQUISITION_SOURCE_LABELS[row.source]}</td><td className="p-3">{row.workshops}</td><td className="p-3">{row.active}</td><td className="p-3">{row.purchased}</td><td className="p-3 text-right">{formatMinor(row.revenueMinor)}</td></tr>)}</tbody></table>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {counters.map((c) => {
          const content = (
            <>
              <c.icon className={`size-4 ${c.tone}`} />
              <span className="font-semibold text-foreground">{c.value}</span>
              <span className="text-muted-foreground">{c.label}</span>
            </>
          )
          const box = "flex items-center gap-2 rounded-lg border bg-card px-4 py-3 text-sm"
          // Kapalı şube için süzgeçli liste yok (#1191): düz sayaç, bağlantı değil.
          return c.href ? (
            <Link key={c.label} href={c.href} className={`${box} transition-colors hover:bg-muted/60`}>
              {content}
            </Link>
          ) : (
            <div key={c.label} className={box}>
              {content}
            </div>
          )
        })}
      </div>

      <HealthBand />

      {/* Konsolun en hassas yeteneği — denetim görebilen herkes açık oturumları
          görür, kesme yetkisi ayrıca `impersonate` ister (BAK-96). */}
      {can(ctx, "viewAudit") && <ActiveImpersonations canRevoke={can(ctx, "impersonate")} />}

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-foreground">Dikkat gerektirenler</h2>
        {workshops.pending === 0 && billing.orderRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Bekleyen iş yok. 👍</p>
        ) : (
          <div className="space-y-2">
            {workshops.pendingPreview.map((w) => (
              <Link
                key={w.id}
                href={`/admin/workshops/${w.id}`}
                className="flex items-center justify-between rounded-lg border bg-card px-4 py-2.5 text-sm transition-colors hover:bg-muted/60"
              >
                <span>
                  <span className="font-medium text-foreground">{w.name}</span>
                  <span className="ml-2 text-muted-foreground">onay bekliyor</span>
                </span>
                <ArrowRight className="size-4 text-muted-foreground" />
              </Link>
            ))}
            {workshops.pending > workshops.pendingPreview.length && (
              <Link
                href="/admin/workshops?approval=pending"
                className="flex items-center justify-between rounded-lg border border-dashed bg-card px-4 py-2.5 text-sm transition-colors hover:bg-muted/60"
              >
                <span className="text-muted-foreground">
                  +{workshops.pending - workshops.pendingPreview.length} iş yeri daha onay bekliyor
                </span>
                <ArrowRight className="size-4 text-muted-foreground" />
              </Link>
            )}
            {billing.orderRows.length > 0 && (
              <Link
                href="/admin/billing"
                className="flex items-center justify-between rounded-lg border bg-card px-4 py-2.5 text-sm transition-colors hover:bg-muted/60"
              >
                <span>
                  <span className="font-medium text-foreground">{billing.orderRows.length} havale</span>
                  <span className="ml-2 text-muted-foreground">teyit bekliyor</span>
                </span>
                <ArrowRight className="size-4 text-muted-foreground" />
              </Link>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
