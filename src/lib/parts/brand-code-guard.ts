import { NextResponse } from "next/server"
import { resolveOrGateResponse } from "@/lib/api-errors"
import { getCurrentUserWithWorkshop } from "@/lib/auth"
import { hasWorkshopFeature } from "@/lib/plan"
import { rateLimit } from "@/lib/rate-limit"
import { parseVehicleTypeIdParam } from "@/lib/parts/bakimx-catalog"
import type { PartLookupScope } from "@/lib/parts/brand-code-queries"

/**
 * `/api/parts/brands` ve `/api/parts/lookup` ortak kapısı (#1148): oturum +
 * kaynak başına plan özelliği + hız sınırı. `workshopId` yalnız oturumdan gelir.
 *
 * Kaynaklar özellik kapısına göre AÇILIR, kapı kapalıysa o kaynak sessizce katkı
 * vermez (uç 403 vermez: Stoktan/Dış alım kullanan atölye katalog özelliği
 * olmadan da marka → kod aramasını kendi stoğunda yapabilmeli). Üçü de kapalıysa
 * boş sonuç döner. Okuma yolu: rol kapısı yok (kardeş katalog uçlarıyla aynı).
 * TecDoc yalnız önbellekten okunur; sağlayıcı kotası harcanmaz.
 */
export async function partLookupGuard(
  request: Request,
): Promise<NextResponse | PartLookupScope> {
  const resolved = await resolveOrGateResponse(getCurrentUserWithWorkshop)
  if (resolved instanceof NextResponse) return resolved
  const { user, workshop } = resolved

  const limit = await rateLimit(`part-lookup:${user.workshopId}`, 120, 60_000)
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Çok fazla arama yapıldı. Lütfen biraz bekleyip tekrar deneyin." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
    )
  }

  const params = new URL(request.url).searchParams
  return {
    workshopId: user.workshopId,
    sources: {
      stock: hasWorkshopFeature(workshop, "partsInventory"),
      bakimx: hasWorkshopFeature(workshop, "bakimxCatalog"),
      catalog: hasWorkshopFeature(workshop, "partsCatalog"),
    },
    vehicleTypeId: parseVehicleTypeIdParam(params.get("vehicleTypeId")),
  }
}
