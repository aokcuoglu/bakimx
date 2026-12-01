import { NextResponse } from "next/server"
import { apiErrorResponse } from "@/lib/api-errors"
import { requireAdminCapability } from "@/lib/admin"
import { prisma } from "@/lib/db"
import { parsePositiveId, parseVehicleTypeIds } from "@/lib/catalog/vehicle-type-lookup"

/**
 * GET /api/admin/vehicle-catalog/types (#1295)
 * - `?ids=1,2,3` → seçili tiplerin adları: `{ names: { [id]: name } }`
 * - `?modelId=`  → modelin araç tipleri: `{ types }`
 */
export async function GET(request: Request) {
  // try dışında: notFound()/redirect() kontrol akışı hatasıdır, yakalanırsa 404 500'e döner.
  await requireAdminCapability("manageCatalog")

  try {
    const { searchParams } = new URL(request.url)

    if (searchParams.has("ids")) {
      const ids = parseVehicleTypeIds(searchParams.get("ids"))
      if (ids.length === 0) return NextResponse.json({ names: {} })

      const types = await prisma.vehicleType.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true },
      })
      const names = Object.fromEntries(types.map((t) => [t.id, t.name]))
      return NextResponse.json({ names })
    }

    const modelId = parsePositiveId(searchParams.get("modelId"))
    if (modelId === null) {
      return NextResponse.json({ error: "modelId zorunludur" }, { status: 400 })
    }

    const types = await prisma.vehicleType.findMany({
      where: { modelId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    })
    return NextResponse.json({ types })
  } catch (error) {
    return apiErrorResponse(error)
  }
}
