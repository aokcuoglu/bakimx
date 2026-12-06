import { customerDisplayName } from "@/lib/format"

export type AgingCustomerSource = {
  id: string
  type: string
  firstName: string | null
  lastName: string | null
  fullName: string | null
  companyName: string | null
  contactName: string | null
  phone: string
}

/** Yaşlandırma raporundaki bir müşteri satırı; ad `customerDisplayName` ile (CSV dışa aktarmayla aynı). */
export function agingCustomerEntry(cust: AgingCustomerSource, amount: number) {
  return { id: cust.id, name: customerDisplayName(cust), phone: cust.phone, amount }
}
