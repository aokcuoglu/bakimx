import { NextResponse } from "next/server"
import { apiErrorResponse } from "@/lib/api-errors"
import { requireBranchAuth } from "@/lib/auth"
import { prisma } from "@/lib/db"

export async function GET() {
  try {
    await requireBranchAuth()
    const brands = await prisma.vehicleBrand.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    })
    return NextResponse.json({ brands })
  } catch (error) {
    return apiErrorResponse(error)
  }
}
