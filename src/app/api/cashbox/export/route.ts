import { NextResponse } from "next/server"
import { gateErrorResponse } from "@/lib/api-errors"
import { assertCan } from "@/lib/rbac"
import { requireAuth } from "@/lib/cashbox/feature-auth"
import { getCollections, getOpenReceivables, getReceivableAging } from "@/lib/cashbox/queries"
import { agingCsv, applyExportLimit, CASHBOX_EXPORT_LIMIT, collectionsCsv, receivablesCsv } from "@/lib/cashbox/export-csv"
import { collectionPeriodFromSearchParams, resolveCollectionRange } from "@/lib/cashbox/period"
import { istanbulDayKey } from "@/lib/istanbul-time"

const EXPORT_TYPES = ["collections", "receivables", "aging"] as const

export async function GET(request: Request) {
  try {
    const user = await requireAuth()
    // Okuma kapısı: salt-okunur atölye kendi kasasını indirebilir, ama izin şart (#1485).
    assertCan(user, "cashbox.manage")
    const { searchParams } = new URL(request.url)
    const type = searchParams.get("type")

    if (type !== "collections" && type !== "receivables" && type !== "aging") {
      return NextResponse.json(
        { error: `Geçersiz dışa aktarma türü. Geçerli türler: ${EXPORT_TYPES.join(", ")}` },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      )
    }

    let csv = ""
    let truncated = false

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
        limit: CASHBOX_EXPORT_LIMIT + 1,
      })

      const limited = applyExportLimit(rows)
      truncated = limited.truncated
      csv = collectionsCsv(limited.rows, truncated)
    } else if (type === "receivables") {
      const limited = applyExportLimit(await getOpenReceivables(user.workshopId, CASHBOX_EXPORT_LIMIT + 1))
      truncated = limited.truncated
      csv = receivablesCsv(limited.rows, truncated)
    } else {
      const aging = await getReceivableAging(user.workshopId)
      csv = agingCsv(aging)
    }

    const headers: Record<string, string> = {
      "Content-Type": "text/csv;charset=utf-8",
      "Content-Disposition": `attachment; filename="bakimx-${type}-${istanbulDayKey(new Date())}.csv"`,
      "Cache-Control": "no-store",
    }
    if (truncated) headers["X-Export-Truncated"] = "1"

    return new NextResponse(csv, { headers })
  } catch (error) {
    const gate = gateErrorResponse(error)
    if (gate) {
      gate.headers.set("Cache-Control", "no-store")
      return gate
    }
    console.error("Export error:", error)
    return NextResponse.json({ error: "Dışa aktarma hatası" }, { status: 500 })
  }
}
