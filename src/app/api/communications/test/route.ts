import { requireFeatureWorkshop } from "@/lib/auth"
import { apiErrorResponse, gateActionResultResponse } from "@/lib/api-errors"
import { isGateActionError } from "@/lib/action-gate-result"
import { NextResponse } from "next/server"
import { sendProviderTestAction } from "@/app/(app)/settings/notifications/actions"

export async function POST(request: Request) {
  try {
    await requireFeatureWorkshop("automatedReminders")
    const formData = await request.formData()
    const result = await sendProviderTestAction(formData)
    if (isGateActionError(result)) return gateActionResultResponse(result)
    return NextResponse.json(result)
  } catch (error) {
    return apiErrorResponse(error)
  }
}
