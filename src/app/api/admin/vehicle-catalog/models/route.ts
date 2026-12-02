import { NextResponse } from "next/server"
import { apiErrorResponse } from "@/lib/api-errors"
import { requireAdminCapability } from "@/lib/admin"
import { prisma } from "@/lib/db"
import { buildModelQuery } from "@/lib/catalog/model-search"
import { parsePositiveId } from "@/lib/catalog/vehicle-type-lookup"

/** GET /api/admin/vehicle-catalog/models?brandId= — markanın modelleri (#1295). */
export async function GET(request: Request) {
  // try dışında: notFound()/redirect() kontrol akışı hatasıdır, yakalanırsa 404 500'e döner.
  await requireAdminCapability("manageCatalog")

  try {
    const brandId = parsePositiveId(new URL(request.url).searchParams.get("brandId"))
    if (brandId === null) {
      return NextResponse.json({ error: "brandId zorunludur" }, { status: 400 })
    }
    const models = await prisma.vehicleModel.findMany(buildModelQuery({ brandId, limit: 200 }))
    return NextResponse.json({ models })
  } catch (error) {
    return apiErrorResponse(error)
  }
}
