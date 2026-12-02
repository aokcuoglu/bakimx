import { createIntakeAction } from "@/app/(app)/intakes/actions"
import { NextResponse } from "next/server"
import { apiErrorResponse, gateActionResultResponse } from "@/lib/api-errors"
import { isGateActionError } from "@/lib/action-gate-result"

export async function POST(request: Request) {
  try {
    const formData = await request.formData()
    const result = await createIntakeAction(formData)
    if (isGateActionError(result)) return gateActionResultResponse(result)
    if (result?.error) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    if (result?.id) {
      return NextResponse.json({ success: true, id: result.id, orderId: result.orderId })
    }
    return NextResponse.json({ error: "Beklenmeyen hata" }, { status: 400 })
  } catch (err) {
    return apiErrorResponse(err)
  }
}