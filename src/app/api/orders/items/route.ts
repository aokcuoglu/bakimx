import { addOrderItemAction, removeOrderItemAction, updateOrderItemAction } from "@/app/(app)/orders/actions"
import { NextResponse } from "next/server"
import { apiErrorResponse, gateActionResultResponse } from "@/lib/api-errors"
import { isGateActionError } from "@/lib/action-gate-result"

export async function POST(request: Request) {
  try {
    const formData = await request.formData()
    const result = await addOrderItemAction(formData)
    if (isGateActionError(result)) return gateActionResultResponse(result)
    if (result?.error) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json({ success: true, id: result.id })
  } catch (err) {
    return apiErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const url = new URL(request.url)
    const id = url.searchParams.get("id")
    const orderId = url.searchParams.get("orderId")
    if (!id || !orderId) {
      return NextResponse.json({ error: "Parametreler eksik" }, { status: 400 })
    }
    const result = await removeOrderItemAction(id, orderId)
    if (isGateActionError(result)) return gateActionResultResponse(result)
    if (result?.error) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return apiErrorResponse(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const url = new URL(request.url)
    const id = url.searchParams.get("id")
    const orderId = url.searchParams.get("orderId")
    if (!id || !orderId) {
      return NextResponse.json({ error: "Parametreler eksik" }, { status: 400 })
    }
    const formData = await request.formData()
    const result = await updateOrderItemAction(id, orderId, formData)
    if (isGateActionError(result)) return gateActionResultResponse(result)
    if (result?.error) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return apiErrorResponse(err)
  }
}
