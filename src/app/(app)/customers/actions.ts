"use server"

import { resolveGate } from "@/lib/action-gate-result"
import { ORDER_TOTALS_ITEM_SELECT } from "@/lib/totals"
import { prisma } from "@/lib/db"
import { requireAuth, requireWritableWorkshop } from "@/lib/auth"
import { customerContactUpdateSchema, customerCreateSchema, customerMergeSchema } from "@/lib/validations/customer"
import { revalidatePath } from "next/cache"
import { AuditLogAction } from "@/lib/audit"
import { normalizePhone } from "@/lib/format"
import {
  isDuplicatePhoneConfirmed,
  resolveDuplicatePhone,
} from "@/lib/customers/duplicate-phone"
import {
  duplicateTaxNumberBlock,
  findCustomersByTaxNumber,
  shouldCheckTaxNumber,
  taxNumberViolationBlock,
} from "@/lib/customers/duplicate-tax-number"
import { isTaxNumberUniqueViolation } from "@/lib/customers/tax-number-index"
import { isUniqueConstraintError } from "@/lib/prisma-errors"
import { getCustomerMergePreview, mergeCustomers } from "@/lib/customers/merge"
import { actorCan } from "@/lib/roles"
import type { CustomerTag, CustomerType, CustomerPriceGroup, CustomerSource, Prisma } from "@prisma/client"

function parseKvkkDate(value: string | null | undefined): Date | null {
  if (!value) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return null
  return d
}

function buildCustomerName(data: {
  type: CustomerType
  firstName?: string | null
  lastName?: string | null
  fullName?: string | null
  companyName?: string | null
}) {
  if (data.type === "corporate") return (data.companyName || "").trim()
  const full = (data.fullName || "").trim()
  if (full) return full
  const first = (data.firstName || "").trim()
  const last = (data.lastName || "").trim()
  return [first, last].filter(Boolean).join(" ")
}

/**
 * Customers that already use this phone in the workshop. More than one is
 * allowed; the caller warns and only proceeds after explicit confirmation.
 * `excludeId` skips the customer being edited so saving their own record
 * doesn't collide with itself.
 */
async function findCustomersByPhone(
  workshopId: string,
  phone: string,
  excludeId?: string,
) {
  if (!phone) return []
  const matches = await prisma.customer.findMany({
    where: {
      workshopId,
      phone,
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
    select: { id: true, type: true, firstName: true, lastName: true, fullName: true, companyName: true },
    orderBy: { createdAt: "asc" },
    take: 20,
  })
  return matches.map((match) => ({ id: match.id, label: buildCustomerName(match) || match.id }))
}

export async function createCustomerAction(formData: FormData) {
  const gate = await resolveGate(() => requireWritableWorkshop("records.create"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  const type = (formData.get("type") as string) || "individual"
  const raw = {
    type,
    firstName: (formData.get("firstName") as string || "").trim(),
    lastName: (formData.get("lastName") as string || "").trim(),
    fullName: (formData.get("fullName") as string || "").trim(),
    companyName: (formData.get("companyName") as string || "").trim(),
    contactName: (formData.get("contactName") as string || "").trim(),
    phone: normalizePhone(formData.get("phone") as string || ""),
    phone2: normalizePhone(formData.get("phone2") as string || ""),
    email: (formData.get("email") as string || "").trim(),
    city: (formData.get("city") as string || "").trim(),
    district: (formData.get("district") as string || "").trim(),
    address: (formData.get("address") as string || "").trim(),
    identityNumber: (formData.get("identityNumber") as string || "").trim(),
    taxNumber: (formData.get("taxNumber") as string || "").trim(),
    taxOffice: (formData.get("taxOffice") as string || "").trim(),
    notes: (formData.get("notes") as string || "").trim(),
    tag: ((formData.get("tag") as string) || "standard") as CustomerTag,
    source: ((formData.get("source") as string) || "") as CustomerSource | "",
    priceGroup: ((formData.get("priceGroup") as string) || "standard") as CustomerPriceGroup,
    discountRate: (formData.get("discountRate") as string) || "0",
    riskNote: (formData.get("riskNote") as string || "").trim(),
    whatsappConsent: formData.get("whatsappConsent") === "on" || formData.get("whatsappConsent") === "true",
    smsConsent: formData.get("smsConsent") === "on" || formData.get("smsConsent") === "true",
    emailConsent: formData.get("emailConsent") === "on" || formData.get("emailConsent") === "true",
    kvkkApprovedAt: (formData.get("kvkkApprovedAt") as string) || "",
  }

  const parsed = customerCreateSchema.safeParse(raw)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }

  const data = parsed.data

  // Vergi no eşleşmesi kesin engeldir (onay alanı yok, müşteri tipinden
  // bağımsız); telefon eşleşmesi uyarıdır. Önce kesin olan bakılır (#1238).
  const taxDigits = shouldCheckTaxNumber({ taxNumber: data.taxNumber })
  if (taxDigits) {
    const taxOwners = await findCustomersByTaxNumber(prisma, user.workshopId, taxDigits)
    if (taxOwners.length > 0) return { ...duplicateTaxNumberBlock(taxOwners) }
  }

  const phoneOwners = await findCustomersByPhone(user.workshopId, data.phone)
  const duplicate = resolveDuplicatePhone(phoneOwners, isDuplicatePhoneConfirmed(formData))
  if (!duplicate.ok) {
    return {
      error: duplicate.error,
      duplicateKind: duplicate.duplicateKind,
      existingCustomer: duplicate.existingCustomer,
      existingCustomers: duplicate.existingCustomers,
    }
  }

  const customerType: CustomerType = data.type === "corporate" ? "corporate" : "individual"
  const firstName = customerType === "individual" ? (data.firstName || data.fullName || "").trim() || null : (data.contactName || "").trim() || null
  const lastName = customerType === "individual" ? (data.lastName || "").trim() || null : null
  const fullName = buildCustomerName({
    type: customerType,
    firstName: data.firstName,
    lastName: data.lastName,
    fullName: data.fullName,
    companyName: data.companyName,
  })
  const companyName = customerType === "corporate" ? (data.companyName || "").trim() || null : null

  let customer
  try {
    customer = await prisma.customer.create({
      data: {
        workshopId: user.workshopId,
        type: customerType,
        firstName,
        lastName,
        fullName: fullName || null,
        companyName,
        contactName: customerType === "corporate" ? (data.contactName || "").trim() || null : null,
        phone: data.phone,
        phone2: (data.phone2 || "").trim() || null,
        email: data.email || null,
        city: (data.city || "").trim() || null,
        district: (data.district || "").trim() || null,
        address: (data.address || "").trim() || null,
        identityNumber: (data.identityNumber || "").trim() || null,
        taxNumber: (data.taxNumber || "").trim() || null,
        taxOffice: (data.taxOffice || "").trim() || null,
        notes: (data.notes || "").trim() || null,
        tag: (data.tag || "standard") as CustomerTag,
        source: (data.source || null) as CustomerSource | null,
        priceGroup: (data.priceGroup || "standard") as CustomerPriceGroup,
        discountRate: data.discountRate ?? 0,
        riskNote: (data.riskNote || "").trim() || null,
        whatsappConsent: !!data.whatsappConsent,
        smsConsent: !!data.smsConsent,
        emailConsent: !!data.emailConsent,
        kvkkApprovedAt: parseKvkkDate(data.kvkkApprovedAt),
      },
    })
  } catch (err) {
    // Kontrolden sonra başka bir istek aynı vergi numarasını kaydetti (#1251).
    if (isTaxNumberUniqueViolation(err)) {
      return { ...(await taxNumberViolationBlock(prisma, user.workshopId, data.taxNumber)) }
    }
    if (isUniqueConstraintError(err, "phone")) {
      return { error: "Bu telefon numarası henüz ikinci müşteriye açılamadı. Sayfayı yenileyip tekrar deneyin." }
    }
    throw err
  }

  await AuditLogAction(user.workshopId, user.id, "Customer", customer.id, "customer_created")

  revalidatePath("/customers")
  revalidatePath("/customers/balances")
  return { success: true, id: customer.id }
}

export async function updateCustomerAction(customerId: string, formData: FormData) {
  const gate = await resolveGate(() => requireWritableWorkshop("records.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  const existing = await prisma.customer.findFirst({
    where: { id: customerId, workshopId: user.workshopId },
  })
  if (!existing) {
    return { error: "Müşteri bulunamadı veya bu iş yerine ait değil" }
  }

  const type = (formData.get("type") as string) || existing.type || "individual"
  const raw = {
    type,
    firstName: (formData.get("firstName") as string || "").trim(),
    lastName: (formData.get("lastName") as string || "").trim(),
    fullName: (formData.get("fullName") as string || "").trim(),
    companyName: (formData.get("companyName") as string || "").trim(),
    contactName: (formData.get("contactName") as string || "").trim(),
    phone: normalizePhone(formData.get("phone") as string || ""),
    phone2: normalizePhone(formData.get("phone2") as string || ""),
    email: (formData.get("email") as string || "").trim(),
    city: (formData.get("city") as string || "").trim(),
    district: (formData.get("district") as string || "").trim(),
    address: (formData.get("address") as string || "").trim(),
    identityNumber: (formData.get("identityNumber") as string || "").trim(),
    taxNumber: (formData.get("taxNumber") as string || "").trim(),
    taxOffice: (formData.get("taxOffice") as string || "").trim(),
    notes: (formData.get("notes") as string || "").trim(),
    tag: ((formData.get("tag") as string) || "standard") as CustomerTag,
    source: ((formData.get("source") as string) || "") as CustomerSource | "",
    priceGroup: ((formData.get("priceGroup") as string) || "standard") as CustomerPriceGroup,
    discountRate: (formData.get("discountRate") as string) || "0",
    riskNote: (formData.get("riskNote") as string || "").trim(),
    whatsappConsent: formData.get("whatsappConsent") === "on" || formData.get("whatsappConsent") === "true",
    smsConsent: formData.get("smsConsent") === "on" || formData.get("smsConsent") === "true",
    emailConsent: formData.get("emailConsent") === "on" || formData.get("emailConsent") === "true",
    kvkkApprovedAt: (formData.get("kvkkApprovedAt") as string) || "",
  }

  const parsed = customerCreateSchema.safeParse(raw)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }

  const data = parsed.data

  // Başka bir müşterinin vergi numarasına geçilemez (#1238). Numara
  // değişmediyse kontrol atlanır; tip değişikliği kuralı etkilemez (#1251).
  const taxDigits = shouldCheckTaxNumber({
    taxNumber: data.taxNumber,
    previousTaxNumber: existing.taxNumber,
  })
  if (taxDigits) {
    const taxOwners = await findCustomersByTaxNumber(prisma, user.workshopId, taxDigits, customerId)
    if (taxOwners.length > 0) return { ...duplicateTaxNumberBlock(taxOwners) }
  }

  const phoneOwners = await findCustomersByPhone(user.workshopId, data.phone, customerId)
  const duplicate = resolveDuplicatePhone(phoneOwners, isDuplicatePhoneConfirmed(formData))
  if (!duplicate.ok) {
    return {
      error: duplicate.error,
      duplicateKind: duplicate.duplicateKind,
      existingCustomer: duplicate.existingCustomer,
      existingCustomers: duplicate.existingCustomers,
    }
  }

  const customerType: CustomerType = data.type === "corporate" ? "corporate" : "individual"
  const firstName = customerType === "individual" ? (data.firstName || data.fullName || "").trim() || null : (data.contactName || "").trim() || null
  const lastName = customerType === "individual" ? (data.lastName || "").trim() || null : null
  const fullName = buildCustomerName({
    type: customerType,
    firstName: data.firstName,
    lastName: data.lastName,
    fullName: data.fullName,
    companyName: data.companyName,
  })
  const companyName = customerType === "corporate" ? (data.companyName || "").trim() || null : null

  try {
    await prisma.customer.update({
      where: { id: customerId, workshopId: user.workshopId },
      data: {
        type: customerType,
        firstName,
        lastName,
        fullName: fullName || null,
        companyName,
        contactName: customerType === "corporate" ? (data.contactName || "").trim() || null : null,
        phone: data.phone,
        phone2: (data.phone2 || "").trim() || null,
        email: data.email || null,
        city: (data.city || "").trim() || null,
        district: (data.district || "").trim() || null,
        address: (data.address || "").trim() || null,
        identityNumber: (data.identityNumber || "").trim() || null,
        taxNumber: (data.taxNumber || "").trim() || null,
        taxOffice: (data.taxOffice || "").trim() || null,
        notes: (data.notes || "").trim() || null,
        tag: (data.tag || "standard") as CustomerTag,
        source: (data.source || null) as CustomerSource | null,
        priceGroup: (data.priceGroup || "standard") as CustomerPriceGroup,
        discountRate: data.discountRate ?? 0,
        riskNote: (data.riskNote || "").trim() || null,
        whatsappConsent: !!data.whatsappConsent,
        smsConsent: !!data.smsConsent,
        emailConsent: !!data.emailConsent,
        kvkkApprovedAt: parseKvkkDate(data.kvkkApprovedAt),
      },
    })
  } catch (err) {
    // Kontrolden sonra başka bir istek aynı vergi numarasını kaydetti (#1251).
    if (isTaxNumberUniqueViolation(err)) {
      return { ...(await taxNumberViolationBlock(prisma, user.workshopId, data.taxNumber, customerId)) }
    }
    if (isUniqueConstraintError(err, "phone")) {
      return { error: "Bu telefon numarası henüz ikinci müşteriye açılamadı. Sayfayı yenileyip tekrar deneyin." }
    }
    throw err
  }

  await AuditLogAction(user.workshopId, user.id, "Customer", customerId, "customer_updated")

  revalidatePath("/customers")
  revalidatePath(`/customers/${customerId}`)
  revalidatePath("/customers/balances")
  return { success: true, id: customerId }
}

/**
 * Araç Kabul müşteri kartından iletişim bilgisi güncellemesi (ad, soyad / firma
 * adı, telefon). Müşteri tipi DEĞİŞMEZ ve diğer alanlara dokunulmaz. Telefon
 * başka müşteride kayıtlıysa tam formdaki gibi uyarı döner; kullanıcı onaylarsa
 * (`ALLOW_DUPLICATE_PHONE_FIELD`) kaydedilir.
 */
export async function updateCustomerContactAction(customerId: string, formData: FormData) {
  const gate = await resolveGate(() => requireWritableWorkshop("records.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  const existing = await prisma.customer.findFirst({
    where: { id: customerId, workshopId: user.workshopId },
    select: { id: true, type: true, firstName: true, lastName: true, fullName: true, companyName: true, phone: true },
  })
  if (!existing) {
    return { error: "Müşteri bulunamadı veya bu iş yerine ait değil" }
  }

  const parsed = customerContactUpdateSchema.safeParse({
    firstName: (formData.get("firstName") as string) ?? "",
    lastName: (formData.get("lastName") as string) ?? "",
    fullName: (formData.get("fullName") as string) ?? "",
    companyName: (formData.get("companyName") as string) ?? "",
    contactName: (formData.get("contactName") as string) ?? "",
    phone: normalizePhone((formData.get("phone") as string) || ""),
  })
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }
  const data = parsed.data
  const previousType: CustomerType = existing.type === "corporate" ? "corporate" : "individual"
  // Kart "Kurumsal" düğmesiyle tipi değiştirebilir. Yalnız iki bilinen değer
  // kabul edilir; alan gelmezse ya da tanınmazsa mevcut tip korunur.
  const requestedType = formData.get("type")
  const customerType: CustomerType =
    requestedType === "corporate" || requestedType === "individual" ? requestedType : previousType
  const typeChanged = customerType !== previousType
  if (customerType === "individual" && !data.firstName) return { error: "Ad zorunludur" }
  if (customerType === "corporate" && !data.companyName) return { error: "Firma adı zorunludur" }

  // Kart vergi numarası yazmaz; vergi no kuralı tipten bağımsız olduğundan
  // (#1251) tip değişikliği için ayrıca kontrol gerekmez.

  const phoneOwners = await findCustomersByPhone(user.workshopId, data.phone, customerId)
  const duplicate = resolveDuplicatePhone(phoneOwners, isDuplicatePhoneConfirmed(formData))
  if (!duplicate.ok) {
    return {
      error: duplicate.error,
      duplicateKind: duplicate.duplicateKind,
      existingCustomer: duplicate.existingCustomer,
      existingCustomers: duplicate.existingCustomers,
    }
  }

  const update: Prisma.CustomerUpdateInput =
    customerType === "corporate"
      ? {
          ...(typeChanged && { type: "corporate" }),
          companyName: data.companyName,
          fullName: data.companyName,
          // Yetkili kişi: oluşturma yolundaki gibi contactName + firstName.
          contactName: data.contactName || null,
          firstName: data.contactName || null,
          lastName: null,
          phone: data.phone,
        }
      : {
          ...(typeChanged && { type: "individual" }),
          firstName: data.firstName,
          lastName: data.lastName || null,
          fullName: buildCustomerName({ type: "individual", firstName: data.firstName, lastName: data.lastName, fullName: data.fullName }),
          phone: data.phone,
        }

  try {
    await prisma.customer.update({ where: { id: customerId, workshopId: user.workshopId }, data: update })
  } catch (err) {
    if (isUniqueConstraintError(err, "phone")) {
      return { error: "Bu telefon numarası henüz ikinci müşteriye açılamadı. Sayfayı yenileyip tekrar deneyin." }
    }
    throw err
  }

  const label = buildCustomerName({ type: customerType, firstName: data.firstName, lastName: data.lastName, fullName: data.fullName, companyName: data.companyName })
  await AuditLogAction(
    user.workshopId,
    user.id,
    "Customer",
    customerId,
    "customer_updated",
    JSON.stringify({
      source: "intake_owner_card",
      before: { type: previousType, name: buildCustomerName({ ...existing, type: previousType }), phone: existing.phone },
      after: { type: customerType, name: label, phone: data.phone },
    }),
  )

  revalidatePath("/customers")
  revalidatePath(`/customers/${customerId}`)
  return { success: true as const, id: customerId, label }
}

export async function deleteCustomerAction(customerId: string) {
  const gate = await resolveGate(() => requireWritableWorkshop("records.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value
  const existing = await prisma.customer.findFirst({
    where: { id: customerId, workshopId: user.workshopId },
    include: {
      _count: {
        select: {
          vehicles: true,
          intakes: true,
          quotes: true,
          appointments: true,
          reminders: true,
          collections: true,
        },
      },
    },
  })
  if (!existing) {
    return { error: "Müşteri bulunamadı veya bu iş yerine ait değil" }
  }
  const related: string[] = []
  if (existing._count.vehicles > 0) related.push(`${existing._count.vehicles} araç`)
  if (existing._count.intakes > 0) related.push(`${existing._count.intakes} kabul kaydı`)
  if (existing._count.quotes > 0) related.push(`${existing._count.quotes} teklif`)
  if (existing._count.appointments > 0) related.push(`${existing._count.appointments} randevu`)
  if (existing._count.reminders > 0) related.push(`${existing._count.reminders} hatırlatma`)
  if (existing._count.collections > 0) related.push(`${existing._count.collections} tahsilat`)
  if (related.length > 0) {
    return {
      error: `Bu müşteriye bağlı ${related.join(", ")} var. Önce ilişkili kayıtları silmeniz gerekir.`,
    }
  }
  await prisma.customer.delete({
    where: { id: customerId, workshopId: user.workshopId },
  })
  await AuditLogAction(user.workshopId, user.id, "Customer", customerId, "customer_deleted")
  revalidatePath("/customers")
  revalidatePath("/customers/balances")
  return { success: true }
}

/**
 * Birleştirme önizlemesi (#1237): salt okunur — hangi kayıt kalır, kaç satır
 * taşınır, hangi alanlar dolar/çakışır. `workshopId` oturumdan gelir.
 */
export async function getCustomerMergePreviewAction(survivorId: string, duplicateIds: string[]) {
  const user = await requireAuth()
  // Birleştirmeyle ve Olası Mükerrerler sayfasıyla aynı yetki.
  if (!actorCan(user, "records.manage")) return { error: "Bu işlem için yetkiniz yok" }
  const parsed = customerMergeSchema.safeParse({ survivorId, duplicateIds })
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz seçim" }
  }
  const result = await getCustomerMergePreview(prisma, { workshopId: user.workshopId, ...parsed.data })
  if (!result.ok) return { error: result.error }
  return { success: true as const, preview: result.preview }
}

/**
 * Mükerrer müşterileri ana kayda birleştirir (#1237): ilişkiler taşınır, boş
 * alanlar doldurulur, kopyalar silinir, ana kayda `customer_merged` yazılır —
 * tek transaction (`@/lib/customers/merge`).
 */
export async function mergeCustomersAction(survivorId: string, duplicateIds: string[]) {
  const gate = await resolveGate(() => requireWritableWorkshop("records.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value
  const parsed = customerMergeSchema.safeParse({ survivorId, duplicateIds })
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz seçim" }
  }
  const result = await mergeCustomers(prisma, {
    workshopId: user.workshopId,
    actorUserId: user.id,
    ...parsed.data,
  })
  if (!result.ok) return { error: result.error }

  revalidatePath("/customers")
  revalidatePath(`/customers/${parsed.data.survivorId}`)
  revalidatePath("/customers/balances")
  revalidatePath("/customers/duplicates")
  revalidatePath("/vehicles")
  return { success: true as const, id: parsed.data.survivorId, moved: result.moved }
}

export async function getCustomersAction() {
  const user = await requireAuth()
  const customers = await prisma.customer.findMany({
    where: { workshopId: user.workshopId },
    orderBy: { createdAt: "desc" },
  })
  return customers
}

export async function searchCustomersAction(query: string) {
  const user = await requireAuth()
  const customers = await prisma.customer.findMany({
    where: {
      workshopId: user.workshopId,
      OR: [
        { firstName: { contains: query, mode: "insensitive" } },
        { lastName: { contains: query, mode: "insensitive" } },
        { fullName: { contains: query, mode: "insensitive" } },
        { companyName: { contains: query, mode: "insensitive" } },
        { contactName: { contains: query, mode: "insensitive" } },
        { phone: { contains: query } },
        { phone2: { contains: query } },
        { email: { contains: query, mode: "insensitive" } },
        { vehicles: { some: { plate: { contains: query, mode: "insensitive" } } } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 20,
  })
  return customers
}

export type CustomerListFilter = {
  q?: string
  type?: "individual" | "corporate" | ""
  tag?: string
  source?: string
}

export async function listCustomersForWorkshop(
  filter: CustomerListFilter
) {
  const { workshopId } = await requireAuth()
  const where: Prisma.CustomerWhereInput = { workshopId }
  if (filter.q && filter.q.trim()) {
    const q = filter.q.trim()
    where.OR = [
      { firstName: { contains: q, mode: "insensitive" } },
      { lastName: { contains: q, mode: "insensitive" } },
      { fullName: { contains: q, mode: "insensitive" } },
      { companyName: { contains: q, mode: "insensitive" } },
      { contactName: { contains: q, mode: "insensitive" } },
      { phone: { contains: q } },
      { phone2: { contains: q } },
      { email: { contains: q, mode: "insensitive" } },
      { vehicles: { some: { plate: { contains: q, mode: "insensitive" } } } },
    ]
  }
  if (filter.type === "individual" || filter.type === "corporate") {
    where.type = filter.type
  }
  if (filter.tag) {
    where.tag = filter.tag as CustomerTag
  }
  if (filter.source) {
    where.source = filter.source as CustomerSource
  }

  return prisma.customer.findMany({
    where,
    include: {
      _count: { select: { vehicles: true, intakes: true } },
      vehicles: { select: { id: true, plate: true } },
      intakes: {
        select: {
          id: true,
          order: {
            select: {
              id: true,
              workOrderNo: true,
              status: true,
              paymentStatus: true,
              items: { select: ORDER_TOTALS_ITEM_SELECT },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  })
}
