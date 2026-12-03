import { updatePassportTokenAction, deletePassportTokenAction } from "@/app/(app)/vehicles/[id]/passport/actions"
import { NextResponse } from "next/server"
import { apiErrorResponse, gateActionResultResponse } from "@/lib/api-errors"
import { isGateActionError } from "@/lib/action-gate-result"

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; tokenId: string }> }) {
  try {
    const { id, tokenId } = await params
    const body = await request.json().catch(() => null)
    const result = await updatePassportTokenAction(tokenId, id, body)
    if (isGateActionError(result)) return gateActionResultResponse(result)
    if (result?.error) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return apiErrorResponse(err)
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; tokenId: string }> }) {
  try {
    const { id, tokenId } = await params
    const result = await deletePassportTokenAction(tokenId, id)
    if (isGateActionError(result)) return gateActionResultResponse(result)
    if (result?.error) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return apiErrorResponse(err)
  }
}