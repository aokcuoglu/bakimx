import { NextResponse } from "next/server"
import { gateErrorResponse } from "@/lib/api-errors"
import { requireAuth } from "@/lib/cashbox/feature-auth"
import { getCollections, getOpenReceivables, getReceivableAging } from "@/lib/cashbox/queries"
import { agingCsv, collectionsCsv, receivablesCsv } from "@/lib/cashbox/export-csv"
import { collectionPeriodFromSearchParams, resolveCollectionRange } from "@/lib/cashbox/period"
import { istanbulDayKey } from "@/lib/istanbul-time"

export async function GET(request: Request) {
  try {
    const user = await requireAuth()
    const { searchParams } = new URL(request.url)
    const type = searchParams.get("type") || "collections"

    let csv = ""

    if (type === "collections") {
      const q = searchParams.get("q") || undefined
      const method = searchParams.get("method") || undefined
      const status = searchParams.get("status") || undefined
      // Ekranla aynı çözümleyici — CSV listedeki kayıtların aynısını verir (#906).
      const range = resolveCollectionRange(collectionPeriodFromSearchParams(searchParams))

      const { rows } = await getCollections(user.workshopId, {
        q,
        method,
        status,
        rangeStart: range.start,
        rangeEnd: range.end,
        limit: 5000,
      })

      csv = collectionsCsv(rows)
    } else if (type === "receivables") {
      const receivables = await getOpenReceivables(user.workshopId, 5000)
      csv = receivablesCsv(receivables)
    } else if (type === "aging") {
      const aging = await getReceivableAging(user.workshopId)
      csv = agingCsv(aging)
    }

    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv;charset=utf-8",
        "Content-Disposition": `attachment; filename="bakimx-${type}-${istanbulDayKey(new Date())}.csv"`,
      },
    })
  } catch (error) {
    const gate = gateErrorResponse(error)
    if (gate) return gate
    console.error("Export error:", error)
    return NextResponse.json({ error: "Dışa aktarma hatası" }, { status: 500 })
  }
}
