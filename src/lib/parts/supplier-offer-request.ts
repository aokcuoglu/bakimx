import type { OfferResponse } from "@/lib/parts/supplier-price-responses"

export type OfferRequestState = {
  partNo: string
  /** Open-session id the response was fetched for; bumps on every dialog open. */
  session: number
  result: OfferResponse
  errorText?: string
}

/**
 * The stored response is shown only for the same part AND the same open session,
 * so reopening the dialog starts from loading instead of replaying the last result.
 */
export function visibleOfferRequest(
  request: OfferRequestState | null,
  partNo: string,
  session: number,
): OfferRequestState | null {
  return request && request.partNo === partNo && request.session === session ? request : null
}
