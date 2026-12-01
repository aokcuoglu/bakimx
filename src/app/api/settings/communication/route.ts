import { updateCommunicationSettingsAction } from "@/app/(app)/settings/actions"
import { rateLimit } from "@/lib/rate-limit"
import { NextResponse } from "next/server"
import { apiErrorResponse, gateActionResultResponse } from "@/lib/api-errors"
import { isGateActionError } from "@/lib/action-gate-result"

export async function POST(request: Request) {
  const clientId = request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || "unknown"
  const { allowed, retryAfterMs } = await rateLimit(`settings-communication:${clientId}`)
  if (!allowed) {
    return NextResponse.json(
      { error: "Çok fazla istek. Lütfen bekleyin." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } }
    )
  }

  try {
    const formData = await request.formData()
    const result = await updateCommunicationSettingsAction(formData)
    if (isGateActionError(result)) return gateActionResultResponse(result)
    if (result?.error) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return apiErrorResponse(err)
  }
}