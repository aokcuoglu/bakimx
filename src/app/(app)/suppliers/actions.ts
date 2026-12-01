"use server"

import { resolveGate } from "@/lib/action-gate-result"
import { prisma } from "@/lib/db"
import { requireWritableFeatureWorkshop } from "@/lib/auth"
import type { Permission } from "@/lib/roles"
import { revalidatePath } from "next/cache"
import { supplierCreateSchema, supplierUpdateSchema } from "@/lib/validations/supplier"
import { getValidationError } from "@/lib/validations/shared"
import { AuditLogAction } from "@/lib/audit"

function requireWritableWorkshop(permission: Permission) {
  return requireWritableFeatureWorkshop(permission, "procurement")
}

export async function createSupplierAction(formData: FormData) {
  const gate = await resolveGate(() => requireWritableWorkshop("catalog.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value
  const workshopId = user.workshopId

  const raw: Record<string, string | string[]> = {}
  const fields = ["name", "contactPerson", "phone", "phone2", "email", "website", "city", "district", "address", "taxNumber", "taxOffice", "paymentTermDays", "averageDeliveryDays", "performanceNote", "internalNote", "isActive"]
  for (const f of fields) {
    const v = formData.get(f)
    if (v != null && typeof v === "string") raw[f] = v
  }
  // Kategori çoklu seçim: her değer ayrı bir "categories" alanı olarak gelir.
  raw.categories = formData.getAll("categories").filter((v): v is string => typeof v === "string" && v.length > 0)

  const parsed = supplierCreateSchema.safeParse(raw)
  if (!parsed.success) return { error: getValidationError(parsed) }

  const supplier = await prisma.supplier.create({
    data: {
      workshopId,
      name: parsed.data.name,
      contactPerson: parsed.data.contactPerson || null,
      phone: parsed.data.phone || null,
      phone2: parsed.data.phone2 || null,
      email: parsed.data.email || null,
      website: parsed.data.website || null,
      city: parsed.data.city || null,
      district: parsed.data.district || null,
      address: parsed.data.address || null,
      taxNumber: parsed.data.taxNumber || null,
      taxOffice: parsed.data.taxOffice || null,
      categories: parsed.data.categories ?? [],
      paymentTermDays: parsed.data.paymentTermDays != null && parsed.data.paymentTermDays !== "" ? Number(parsed.data.paymentTermDays) : null,
      averageDeliveryDays: parsed.data.averageDeliveryDays != null && parsed.data.averageDeliveryDays !== "" ? Number(parsed.data.averageDeliveryDays) : null,
      performanceNote: parsed.data.performanceNote || null,
      internalNote: parsed.data.internalNote || null,
      isActive: parsed.data.isActive ?? true,
    },
  })

  await AuditLogAction(workshopId, user.id, "Supplier", supplier.id, "supplier_created")
  revalidatePath("/suppliers")
  return { success: true, id: supplier.id }
}

export async function updateSupplierAction(supplierId: string, formData: FormData) {
  const gate = await resolveGate(() => requireWritableWorkshop("catalog.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value
  const workshopId = user.workshopId

  const supplier = await prisma.supplier.findFirst({
    where: { id: supplierId, workshopId },
  })
  if (!supplier) return { error: "Tedarikçi bulunamadı" }

  const raw: Record<string, string | string[]> = {}
  const fields = ["name", "contactPerson", "phone", "phone2", "email", "website", "city", "district", "address", "taxNumber", "taxOffice", "paymentTermDays", "averageDeliveryDays", "performanceNote", "internalNote", "isActive"]
  for (const f of fields) {
    const v = formData.get(f)
    if (v != null && typeof v === "string") raw[f] = v
  }
  // Kategori çoklu seçim: her değer ayrı bir "categories" alanı olarak gelir.
  raw.categories = formData.getAll("categories").filter((v): v is string => typeof v === "string" && v.length > 0)

  const parsed = supplierUpdateSchema.safeParse(raw)
  if (!parsed.success) return { error: getValidationError(parsed) }

  await prisma.supplier.updateMany({
    where: { id: supplierId, workshopId },
    data: {
      name: parsed.data.name,
      contactPerson: parsed.data.contactPerson || null,
      phone: parsed.data.phone || null,
      phone2: parsed.data.phone2 || null,
      email: parsed.data.email || null,
      website: parsed.data.website || null,
      city: parsed.data.city || null,
      district: parsed.data.district || null,
      address: parsed.data.address || null,
      taxNumber: parsed.data.taxNumber || null,
      taxOffice: parsed.data.taxOffice || null,
      categories: parsed.data.categories ?? [],
      paymentTermDays: parsed.data.paymentTermDays != null && parsed.data.paymentTermDays !== "" ? Number(parsed.data.paymentTermDays) : null,
      averageDeliveryDays: parsed.data.averageDeliveryDays != null && parsed.data.averageDeliveryDays !== "" ? Number(parsed.data.averageDeliveryDays) : null,
      performanceNote: parsed.data.performanceNote || null,
      internalNote: parsed.data.internalNote || null,
      isActive: parsed.data.isActive ?? true,
    },
  })

  await AuditLogAction(workshopId, user.id, "Supplier", supplierId, "supplier_updated")
  revalidatePath(`/suppliers/${supplierId}`)
  revalidatePath("/suppliers")
  return { success: true, id: supplierId }
}

export async function deactivateSupplierAction(supplierId: string) {
  const gate = await resolveGate(() => requireWritableWorkshop("catalog.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value
  const workshopId = user.workshopId

  const supplier = await prisma.supplier.findFirst({
    where: { id: supplierId, workshopId },
  })
  if (!supplier) return { error: "Tedarikçi bulunamadı" }

  await prisma.supplier.updateMany({
    where: { id: supplierId, workshopId },
    data: { isActive: false },
  })

  await AuditLogAction(workshopId, user.id, "Supplier", supplierId, "supplier_deactivated")
  revalidatePath(`/suppliers/${supplierId}`)
  revalidatePath("/suppliers")
  return { success: true }
}

export async function reactivateSupplierAction(supplierId: string) {
  const gate = await resolveGate(() => requireWritableWorkshop("catalog.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value
  const workshopId = user.workshopId

  const supplier = await prisma.supplier.findFirst({
    where: { id: supplierId, workshopId },
  })
  if (!supplier) return { error: "Tedarikçi bulunamadı" }

  await prisma.supplier.updateMany({
    where: { id: supplierId, workshopId },
    data: { isActive: true },
  })

  await AuditLogAction(workshopId, user.id, "Supplier", supplierId, "supplier_reactivated")
  revalidatePath(`/suppliers/${supplierId}`)
  revalidatePath("/suppliers")
  return { success: true }
}

export async function deleteSupplierAction(supplierId: string) {
  const gate = await resolveGate(() => requireWritableWorkshop("catalog.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value
  const workshopId = user.workshopId

  const supplier = await prisma.supplier.findFirst({
    where: { id: supplierId, workshopId },
  })
  if (!supplier) return { error: "Tedarikçi bulunamadı" }

  // İki ayrı bağ var ve ikisi de silmeyi engeller:
  // 1) PartStockItem.supplierId — tedarikçinin VARSAYILAN olduğu parçalar.
  // 2) PartSupplierPrice — tedarikçinin yalnız alternatif olarak bulunduğu
  //    fiyat satırları. FK'si ON DELETE RESTRICT olduğu için sayılmazsa silme
  //    Postgres hatasıyla çöker (çağıran taraf dönüş değeri bekliyor, exception
  //    yakalamıyor → hata sınırı + takılı "siliniyor" durumu).
  const [linkedParts, priceRowCount] = await Promise.all([
    prisma.partStockItem.count({ where: { supplierId, workshopId } }),
    prisma.partSupplierPrice.count({ where: { supplierId, workshopId } }),
  ])
  if (linkedParts > 0) {
    return { error: `Bu tedarikçiye ${linkedParts} parça bağlı. Silinemez, pasifleştirin.` }
  }
  if (priceRowCount > 0) {
    return { error: `Bu tedarikçi ${priceRowCount} parçanın fiyat listesinde. Silinemez, pasifleştirin.` }
  }

  await prisma.supplier.deleteMany({
    where: { id: supplierId, workshopId },
  })

  await AuditLogAction(workshopId, user.id, "Supplier", supplierId, "supplier_deleted")
  revalidatePath("/suppliers")
  return { success: true }
}
