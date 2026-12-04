import { NextResponse } from "next/server"
import { apiErrorResponse } from "@/lib/api-errors"
import { requireBranchAuth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { brandModelSearchArgs, sliceModels, WORKSHOP_MODEL_LIMIT } from "@/lib/catalog/model-search"
import { parseWorkshopModelSearchQuery } from "@/lib/validations/vehicle-catalog"

/**
 * GET /api/vehicle-catalog/models?brandId=&q= — markanın modelleri. Küresel
 * referans verisi (workshopId yok); kapı `requireBranchAuth` (#1282). `q`
 * Türkçe/aksan duyarsız sunucuda aranır (#1342).
 */
export async function GET(request: Request) {
  try {
    await requireBranchAuth()
    const parsed = parseWorkshopModelSearchQuery(new URL(request.url).searchParams)
    if (!parsed.success) {
      return NextResponse.json({ error: "brandId zorunludur" }, { status: 400 })
    }
    const { brandId, q } = parsed.data
    const rows = await prisma.vehicleModel.findMany(brandModelSearchArgs(brandId, q, WORKSHOP_MODEL_LIMIT))
    const { models, hasMore } = sliceModels(rows, WORKSHOP_MODEL_LIMIT)
    return NextResponse.json({ models, hasMore })
  } catch (error) {
    return apiErrorResponse(error)
  }
}
