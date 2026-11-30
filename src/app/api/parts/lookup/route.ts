import { NextResponse } from "next/server"
import { z } from "zod"
import { apiErrorResponse } from "@/lib/api-errors"
import { partLookupGuard } from "@/lib/parts/brand-code-guard"
import { lookupPartByBrandAndCode } from "@/lib/parts/brand-code-queries"

const querySchema = z.object({
  brand: z.string().trim().min(1).max(80),
  code: z.string().trim().min(3).max(60),
})

/**
 * Marka + Stok kodu birebir araması — `GET /api/parts/lookup?brand=&code=&vehicleTypeId=`.
 * Eşleşme yoksa `{ result: null }` (404 değil: "kayıt yok" beklenen durum, form
 * serbest girişe devam eder). Birebir eşleşme kuralı: `brand-code-lookup.ts` (#1148).
 */
export async function GET(request: Request) {
  const scope = await partLookupGuard(request)
  if (scope instanceof NextResponse) return scope

  const params = new URL(request.url).searchParams
  const parsed = querySchema.safeParse({ brand: params.get("brand") ?? "", code: params.get("code") ?? "" })
  if (!parsed.success) return NextResponse.json({ result: null })

  try {
    return NextResponse.json({
      result: await lookupPartByBrandAndCode(scope, parsed.data.brand, parsed.data.code),
    })
  } catch (err) {
    console.error("[parts/lookup]", err instanceof Error ? err.message : err)
    return apiErrorResponse(err)
  }
}
