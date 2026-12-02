import { NextResponse } from "next/server"
import { apiErrorResponse } from "@/lib/api-errors"
import { requireAdminCapability } from "@/lib/admin"
import { prisma } from "@/lib/db"
import { MODEL_SCAN_CAP, searchModels } from "@/lib/catalog/model-search"
import { parseAdminModelSearchQuery } from "@/lib/validations/vehicle-catalog"

/**
 * GET /api/admin/vehicle-catalog/models?brandId=&q=&limit= — markanın modelleri
 * (#1295). `q` Türkçe/aksan duyarsız sunucuda aranır, `hasMore` kesilmeyi bildirir (#1308).
 */
export async function GET(request: Request) {
  // try dışında: notFound()/redirect() kontrol akışı hatasıdır, yakalanırsa 404 500'e döner.
  await requireAdminCapability("manageCatalog")

  try {
    const parsed = parseAdminModelSearchQuery(new URL(request.url).searchParams)
    if (!parsed.success) {
      const brandInvalid = parsed.error.issues.some((i) => i.path[0] === "brandId")
      return NextResponse.json(
        { error: brandInvalid ? "brandId zorunludur" : "Geçersiz arama parametresi" },
        { status: 400 },
      )
    }
    const { brandId, q, limit } = parsed.data
    const rows = await prisma.vehicleModel.findMany({
      where: { brandId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
      take: MODEL_SCAN_CAP,
    })
    return NextResponse.json(searchModels(rows, q, limit))
  } catch (error) {
    return apiErrorResponse(error)
  }
}
