/**
 * Same phone may belong to more than one customer in a workshop.
 * Create/update still warns first; a second submit with
 * {@link ALLOW_DUPLICATE_PHONE_FIELD} is required to proceed.
 *
 * #1238: the default path on a match is to USE the existing customer; opening
 * a new record with the same phone is the exception (ghost "Yine de …" action).
 * A tax-number match on a corporate customer is a hard block instead — see
 * `@/lib/customers/duplicate-tax-number`.
 */

export type ExistingCustomer = { id: string; label: string }

/** Which key matched an existing customer: phone warns, tax number blocks. */
export type DuplicateKind = "phone" | "taxNumber"

export const ALLOW_DUPLICATE_PHONE_FIELD = "allowDuplicatePhone"

export function isDuplicatePhoneConfirmed(formData: FormData): boolean {
  const value = formData.get(ALLOW_DUPLICATE_PHONE_FIELD)
  return value === "on" || value === "true" || value === "1"
}

export function duplicatePhoneWarning(existing: ExistingCustomer[]): {
  error: string
  duplicateKind: Extract<DuplicateKind, "phone">
  existingCustomers: ExistingCustomer[]
  existingCustomer: ExistingCustomer
} {
  const names = existing.map((c) => c.label).join(", ")
  const error =
    existing.length === 1
      ? `Bu telefon numarası zaten ${names} adlı müşteriye ait.`
      : `Bu telefon numarası zaten şu müşterilere ait: ${names}.`
  return {
    error,
    duplicateKind: "phone",
    existingCustomers: existing,
    existingCustomer: existing[0],
  }
}

export function resolveDuplicatePhone(existing: ExistingCustomer[], allowDuplicate: boolean) {
  if (existing.length === 0 || allowDuplicate) return { ok: true as const }
  return { ok: false as const, ...duplicatePhoneWarning(existing) }
}
