import { createCustomerAction } from "@/app/(app)/customers/actions"
import { NextResponse } from "next/server"
import { requireBranchAuth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { apiErrorResponse, gateActionResultResponse } from "@/lib/api-errors"
import { isGateActionError } from "@/lib/action-gate-result"
import { customerNameKeyWhere } from "@/lib/customers/name-search"

export async function GET(request: Request) {
  try {
    const user = await requireBranchAuth()
    const { searchParams } = new URL(request.url)
    const q = (searchParams.get("q") || "").trim()
    // SQL LIMIT'e de gider: en az 1, tam sayı, en çok 50.
    const limit = Math.max(1, Math.min(Math.trunc(Number(searchParams.get("limit"))) || 20, 50))

    const where: Record<string, unknown> = { workshopId: user.workshopId }
    if (q) {
      // Boşluk / Türkçe harf duyarsız ad eşleşmesi ("abcoto" → "ABC OTO", #1238).
      const nameKey = customerNameKeyWhere(q)
      where.OR = [
        { firstName: { contains: q, mode: "insensitive" } },
        { lastName: { contains: q, mode: "insensitive" } },
        { fullName: { contains: q, mode: "insensitive" } },
        { companyName: { contains: q, mode: "insensitive" } },
        { phone: { contains: q } },
        ...(nameKey ? [nameKey] : []),
      ]
    }

    const customers = await prisma.customer.findMany({
      where: where as any, // eslint-disable-line @typescript-eslint/no-explicit-any
      select: {
        id: true,
        firstName: true,
        lastName: true,
        fullName: true,
        companyName: true,
        type: true,
        phone: true,
      },
      take: limit,
      orderBy: { createdAt: "desc" },
    })

    return NextResponse.json({ customers })
  } catch (error) {
    return apiErrorResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData()
    const result = await createCustomerAction(formData)
    if (isGateActionError(result)) return gateActionResultResponse(result)
    if (result?.error) {
      return NextResponse.json(
        {
          error: result.error,
          duplicateKind: result.duplicateKind,
          existingCustomer: result.existingCustomer,
          existingCustomers: result.existingCustomers,
        },
        { status: 400 },
      )
    }
    return NextResponse.json({ success: true, id: result.id })
  } catch (err) {
    return apiErrorResponse(err)
  }
}