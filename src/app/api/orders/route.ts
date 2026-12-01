import { createServiceOrderAction } from "@/app/(app)/orders/actions"
import { requireBranchAuth } from "@/lib/auth"
import { NextResponse } from "next/server"
import { apiErrorResponse, gateActionResultResponse } from "@/lib/api-errors"
import { isGateActionError } from "@/lib/action-gate-result"

export async function POST(request: Request) {
  try {
    await requireBranchAuth()
    const body = await request.json()
    const result = await createServiceOrderAction(body.intakeFormId)
    if (isGateActionError(result)) return gateActionResultResponse(result)
    if (result?.error) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json({ success: true, id: result.id })
  } catch (err) {
    return apiErrorResponse(err)
  }
}