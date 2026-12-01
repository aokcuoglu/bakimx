import { createVehicleAction } from "@/app/(app)/vehicles/actions"
import { getAppData } from "@/app/(app)/data"
import { prisma } from "@/lib/db"
import { NextResponse } from "next/server"
import { apiErrorResponse, gateActionResultResponse } from "@/lib/api-errors"
import { isGateActionError } from "@/lib/action-gate-result"

export async function POST(request: Request) {
  try {
    const formData = await request.formData()
    const result = await createVehicleAction(formData)
    if (isGateActionError(result)) return gateActionResultResponse(result)
    if (result?.error) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json({ success: true, id: result.id })
  } catch (err) {
    const response = apiErrorResponse(err)
    if (response.status >= 500) console.error("[POST /api/vehicles] failed:", err)
    return response
  }
}

export async function GET(request: Request) {
  try {
    const { user } = await getAppData()
    const url = new URL(request.url)
    const customerId = url.searchParams.get("customerId")

    const where: Record<string, unknown> = { workshopId: user.workshopId }
    if (customerId) where.customerId = customerId

    const vehicles = await prisma.vehicle.findMany({
      where,
      include: { customer: true },
      orderBy: { createdAt: "desc" },
    })

    return NextResponse.json(vehicles)
  } catch (err) {
    return apiErrorResponse(err)
  }
}