import { createCollectionAction } from "@/app/(app)/cashbox/actions"
import { requireAuth } from "@/lib/cashbox/feature-auth"
import { NextResponse } from "next/server"
import { apiErrorResponse, gateActionResultResponse } from "@/lib/api-errors"
import { isGateActionError } from "@/lib/action-gate-result"

export async function POST(request: Request) {
  try {
    await requireAuth()
    const formData = await request.formData()
    const result = await createCollectionAction(formData)
    if (isGateActionError(result)) return gateActionResultResponse(result)
    if (result?.error) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json({ success: true, id: result?.id })
  } catch (err) {
    return apiErrorResponse(err)
  }
}
