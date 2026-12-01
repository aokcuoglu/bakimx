import { NextResponse } from "next/server"
import { apiErrorResponse } from "@/lib/api-errors"
import { requireAdminCapability } from "@/lib/admin"
import { prisma } from "@/lib/db"

/**
 * GET /api/admin/vehicle-catalog/brands — admin ürün formundaki araç tipi
 * seçicisi için marka listesi (#1295). Marka/model/tip küresel referans
 * verisidir (workshopId yok); atölye route'u iç personele 403 döndüğü için
 * admin yüzeyi kendi kapısıyla okur.
 */
export async function GET() {
  // try dışında: notFound()/redirect() kontrol akışı hatasıdır, yakalanırsa 404 500'e döner.
  await requireAdminCapability("manageCatalog")

  try {
    const brands = await prisma.vehicleBrand.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    })
    return NextResponse.json({ brands })
  } catch (error) {
    return apiErrorResponse(error)
  }
}
