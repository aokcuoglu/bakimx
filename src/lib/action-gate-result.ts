import { PermissionError, SeatLimitError } from "@/lib/rbac"
import { PlanFeatureLockedError, PlanWriteLockedError } from "@/lib/plan"
import {
  InternalWorkshopAccessError,
  PasswordChangeRequiredError,
  TechnicianApiForbiddenError,
} from "@/lib/auth-errors"
import { WorkshopQuotaExceededError } from "@/lib/rapidapi-quota"

/**
 * Server action kapı hatalarını `{ error }` sonucuna çevirir (#1225).
 *
 * Action içinde fırlayan kapı hatası (plan kilidi, geçici şifre, koltuk sınırı…)
 * istemcide yakalanmazsa `(app)/error.tsx`e düşer ve üretimde Next iletiyi
 * maskeler: kullanıcı nedeni göremez. Burada tanınan hatalar action'ın mevcut
 * sonuç şekline (`error` + `code`) çevrilir; form bunu zaten Alert/toast ile
 * gösterir. Kapı ÇALIŞIR ve engeller, yalnız sunum değişir.
 *
 * Bilerek ÇEVRİLMEYENLER (yeniden fırlatılır): `BranchClosedError` ve
 * `AccountDeactivatedError` — hata sınıfı bunlar için özel ekran + tam sayfa
 * yenileme ile kurtarır (`(app)/error.tsx`); `UnauthenticatedError`; Next akış
 * hataları (`redirect()`, `notFound()`) ve tanınmayan her şey.
 */

export type GateActionCode =
  | "permission_denied"
  | "plan_locked"
  | "feature_locked"
  | "password_change_required"
  | "internal_account"
  | "seat_limit"
  | "quota_exceeded"

export type GateActionError = {
  error: string
  code: GateActionCode
  /** Sonucun bir kapı hatasından geldiğinin işareti (API route'ları HTTP durumunu buradan kurar). */
  gate: true
  /** `success` ayrımlı birleşimlerde (`if (!result.success)`) daraltmanın çalışması için. */
  success?: undefined
  lockReason?: string | null
  feature?: string
}

/** Kod → HTTP durumu; `gateErrorResponse` (api-errors.ts) ile aynı eşleme. */
export const GATE_ACTION_STATUS: Record<GateActionCode, number> = {
  permission_denied: 403,
  plan_locked: 403,
  feature_locked: 403,
  password_change_required: 403,
  internal_account: 403,
  seat_limit: 409,
  quota_exceeded: 429,
}

export function gateActionError(err: unknown): GateActionError | null {
  if (err instanceof PermissionError) {
    return { error: err.message, code: "permission_denied", gate: true }
  }
  if (err instanceof TechnicianApiForbiddenError) {
    return { error: err.message, code: "permission_denied", gate: true }
  }
  if (err instanceof PlanWriteLockedError) {
    return { error: err.message, code: err.code, gate: true, lockReason: err.lockReason }
  }
  if (err instanceof PlanFeatureLockedError) {
    return { error: err.message, code: err.code, gate: true, feature: err.feature }
  }
  if (
    err instanceof PasswordChangeRequiredError ||
    err instanceof InternalWorkshopAccessError ||
    err instanceof SeatLimitError ||
    err instanceof WorkshopQuotaExceededError
  ) {
    return { error: err.message, code: err.code, gate: true }
  }
  return null
}

export function isGateActionError(result: unknown): result is GateActionError {
  return (
    typeof result === "object" &&
    result !== null &&
    (result as { gate?: unknown }).gate === true &&
    typeof (result as { error?: unknown }).error === "string" &&
    typeof (result as { code?: unknown }).code === "string"
  )
}

export type GateResolution<T> = { ok: true; value: T } | { ok: false; result: GateActionError }

/**
 * Kapı çözümlemesini (`requireWritableWorkshop(…)`) çalıştırır; kapı hatası
 * sonuca çevrilir, tanınmayan hata yeniden fırlatılır:
 *
 *   const gate = await resolveGate(() => requireWritableWorkshop("records.create"))
 *   if (!gate.ok) return gate.result
 *   const { user } = gate.value
 */
export async function resolveGate<T>(run: () => Promise<T>): Promise<GateResolution<T>> {
  try {
    return { ok: true, value: await run() }
  } catch (err) {
    const result = gateActionError(err)
    if (result) return { ok: false, result }
    throw err
  }
}

/** `{ ok: true } | { ok: false, error, code? }` sonuç şekilli action'lar için kapı sonucu (#1280). */
export type GateOkFalse = GateActionError & { ok: false }

/**
 * Kapı sonucunu `ok` ayrımlı birleşime uydurur; istemci mevcut `!res.ok` dalıyla
 * okur, `isGateActionError` (API route'ları) yine tanır:
 *
 *   const gate = await resolveGate(() => requireWritableWorkshop("team.manage"))
 *   if (!gate.ok) return gateOkFalse(gate.result)
 */
export function gateOkFalse(result: GateActionError): GateOkFalse {
  return { ok: false, ...result }
}
