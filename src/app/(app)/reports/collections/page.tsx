import { getAppData } from "@/app/(app)/data"
import { requireCashboxView } from "@/lib/cashbox/view-access"
import { getFeaturePaywall } from "@/lib/feature-page-access"
import { AppShell } from "@/components/layout/app-shell"
import { ReportsLayout } from "@/components/reports/reports-layout"
import { CollectionsReport } from "@/components/reports/collections-report"
import { getCollectionReportStats, getDailyCollectionAmounts, getMonthlyCollectionAmounts } from "@/lib/reports/queries"
import { istanbulDateRange } from "@/lib/istanbul-time"

export const metadata = { title: "Tahsilat Raporu" }

export default async function CollectionsReportPage({
  searchParams,
}: {
  searchParams: Promise<{ dateFrom?: string; dateTo?: string }>
}) {
  const paywall = await getFeaturePaywall("reports")
  if (paywall) return paywall
  const { user, workshop } = await getAppData()
  requireCashboxView(user)
  const params = await searchParams
  const workshopId = user.workshopId

  // `YYYY-MM-DD` İstanbul günü, bitiş günü dahil → `[start, end)` (#906).
  const { start, end } = istanbulDateRange(params.dateFrom, params.dateTo)

  const [stats, dailyCollections, monthlyCollections] = await Promise.all([
    getCollectionReportStats(workshopId, start, end),
    getDailyCollectionAmounts(workshopId, 14),
    getMonthlyCollectionAmounts(workshopId, 6),
  ])

  return (
    <AppShell workshopName={workshop?.name} pageTitle="Tahsilat Raporu">
      <ReportsLayout>
        <CollectionsReport
          stats={stats}
          dailyCollections={dailyCollections}
          monthlyCollections={monthlyCollections}
          filters={{ dateFrom: params.dateFrom, dateTo: params.dateTo }}
        />
      </ReportsLayout>
    </AppShell>
  )
}
