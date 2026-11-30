import { NextResponse } from "next/server"
import { apiErrorResponse } from "@/lib/api-errors"
import { partLookupGuard } from "@/lib/parts/brand-code-guard"
import { listPartBrandOptions } from "@/lib/parts/brand-code-queries"

/**
 * Parça ekle formunun Marka listesi — `GET /api/parts/brands?vehicleTypeId=`.
 * Stok kartı + BakımX kataloğu + (araç kataloğa bağlıysa) TecDoc markaları, tek
 * listede. Kapılar ve kapsam: `brand-code-guard.ts` (#1148).
 */
export async function GET(request: Request) {
  const scope = await partLookupGuard(request)
  if (scope instanceof NextResponse) return scope
  try {
    return NextResponse.json({ brands: await listPartBrandOptions(scope) })
  } catch (err) {
    console.error("[parts/brands]", err instanceof Error ? err.message : err)
    return apiErrorResponse(err)
  }
}
