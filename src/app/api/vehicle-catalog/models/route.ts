import { NextResponse } from "next/server"
import { apiErrorResponse } from "@/lib/api-errors"
import { requireBranchAuth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { buildModelQuery } from "@/lib/catalog/model-search"

export async function GET(request: Request) {
  try {
    await requireBranchAuth()
    const { searchParams } = new URL(request.url)
    const brandId = Number(searchParams.get("brandId"))
    if (!Number.isInteger(brandId) || brandId <= 0) {
      return NextResponse.json({ error: "brandId zorunludur" }, { status: 400 })
    }
    const q = searchParams.get("q") || undefined
    const models = await prisma.vehicleModel.findMany(buildModelQuery({ brandId, q }))
    return NextResponse.json({ models })
  } catch (error) {
    return apiErrorResponse(error)
  }
}
