import { NextResponse } from "next/server"
import { PermissionError, SeatLimitError } from "@/lib/rbac"
import { PlanFeatureLockedError, PlanWriteLockedError } from "@/lib/plan"
import { BranchClosedError } from "@/lib/branches/branch-open"
import {
  AccountDeactivatedError,
  InternalWorkshopAccessError,
  PasswordChangeRequiredError,
  TechnicianApiForbiddenError,
  UnauthenticatedError,
} from "@/lib/auth-errors"
import { WorkshopQuotaExceededError } from "@/lib/rapidapi-quota"
import { GATE_ACTION_STATUS, type GateActionError } from "@/lib/action-gate-result"

// NOT: `@/lib/auth` burada İÇE AKTARILMAZ. Çok sayıda route testi onu kısmi
// dışa aktarımlarla `mock.module` eder; buradan import etmek o testleri kırar.
// Kimlik hata sınıfları bu yüzden `@/lib/auth-errors`ta durur.

/** Plan kilidi (salt-okunur mod) için tek yanıt sözleşmesi. */
export function planLockedResponse(err: PlanWriteLockedError): NextResponse {
  return NextResponse.json(
    { error: err.message, code: err.code, lockReason: err.lockReason },
    { status: 403 }
  )
}

/**
 * API route'larının ortak hata çevirisi (#183).
 *
 * Yetki reddi 500 "Bir hata oluştu" olarak dönerse iki şey birden bozulur:
 * kullanıcı neden reddedildiğini öğrenemez, ve log'da gerçek hatalarla
 * yetki redleri birbirine karışır. Kapı hatası 4xx + kendi mesajıyla döner;
 * geri kalan her şey eskisi gibi jenerik 500 kalır (iç detay sızmasın).
 *
 * `gateErrorResponse` yalnız kapı hatalarını çevirir (başka hata için `null`);
 * kendi log/500 yanıtı olan catch blokları önce bunu çağırır.
 */
export function gateErrorResponse(err: unknown): NextResponse | null {
  if (err instanceof PermissionError) {
    return NextResponse.json({ error: err.message }, { status: 403 })
  }
  if (err instanceof PlanWriteLockedError) {
    return planLockedResponse(err)
  }
  if (err instanceof PlanFeatureLockedError) {
    return NextResponse.json(
      { error: err.message, code: err.code, feature: err.feature },
      { status: 403 }
    )
  }
  if (err instanceof BranchClosedError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 403 })
  }
  if (err instanceof UnauthenticatedError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 401 })
  }
  if (
    err instanceof AccountDeactivatedError ||
    err instanceof PasswordChangeRequiredError ||
    err instanceof InternalWorkshopAccessError ||
    err instanceof TechnicianApiForbiddenError
  ) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 403 })
  }
  if (err instanceof SeatLimitError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 409 })
  }
  // Savunmacı eşleme: mevcut API route'ları bu hatayı kendileri yakalıyor; buraya şu an ulaşan yol yok.
  if (err instanceof WorkshopQuotaExceededError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 429 })
  }
  return null
}

/**
 * Action'ın döndürdüğü kapı sonucunu (`resolveGate`) route'ta eski HTTP
 * sözleşmesine geri çevirir: eskiden fırlayıp `gateErrorResponse`a düşüyordu.
 * Route önce `isGateActionError(result)` ile daraltır; kapı sonucu değilse kendi `{ error }` → 400 yoluna devam eder.
 */
export function gateActionResultResponse(result: GateActionError): NextResponse {
  return NextResponse.json(
    { error: result.error, code: result.code, lockReason: result.lockReason, feature: result.feature },
    { status: GATE_ACTION_STATUS[result.code] }
  )
}

export function apiErrorResponse(err: unknown): NextResponse {
  const gate = gateErrorResponse(err)
  if (gate) return gate
  // Kapı hatası olmayan her şey jenerik 500 olur; tek iz bu log (yalnız hata nesnesi).
  console.error("[api] beklenmeyen hata:", err)
  return NextResponse.json({ error: "Bir hata oluştu" }, { status: 500 })
}

/**
 * Kapı hatası fırlatabilen bir çözümlemeyi (`getCurrentUserWithWorkshop` …) çalıştırır;
 * kapı hatasını 4xx yanıta çevirip döndürür, tanınmayan hatayı yeniden fırlatır.
 * try/catch'siz okuma kapıları (`*RouteGuard`) için: kapı hatası 500'e düşmesin.
 */
export async function resolveOrGateResponse<T>(resolve: () => Promise<T>): Promise<T | NextResponse> {
  try {
    return await resolve()
  } catch (err) {
    const gate = gateErrorResponse(err)
    if (gate) return gate
    throw err
  }
}
