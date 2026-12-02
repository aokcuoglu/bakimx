import { NextResponse } from "next/server"
import { apiErrorResponse } from "@/lib/api-errors"
import { requireFeatureWorkshop } from "@/lib/auth"
import { prisma } from "@/lib/db"

export async function GET(request: Request) {
  try {
    const { user } = await requireFeatureWorkshop("partsInventory")
    const { searchParams } = new URL(request.url)
    const q = (searchParams.get("q") || "").trim()
    const limit = Math.min(Number(searchParams.get("limit")) || 20, 50)

    if (!q) {
      return NextResponse.json({ parts: [] })
    }

    const parts = await prisma.partStockItem.findMany({
      where: {
        workshopId: user.workshopId,
        isActive: true,
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { sku: { contains: q, mode: "insensitive" } },
          { oemNo: { contains: q, mode: "insensitive" } },
          { brand: { contains: q, mode: "insensitive" } },
          { barcode: { contains: q } },
        ],
      },
      select: {
        id: true,
        name: true,
        sku: true,
        oemNo: true,
        brand: true,
        stockQty: true,
        criticalStockQty: true,
        salePrice: true,
        unit: true,
        isActive: true,
      },
      orderBy: { name: "asc" },
      take: limit,
    })

    return NextResponse.json({ parts })
  } catch (error) {
    return apiErrorResponse(error)
  }
}
