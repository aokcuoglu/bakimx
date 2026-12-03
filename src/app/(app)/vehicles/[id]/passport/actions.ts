"use server"

import { resolveGate } from "@/lib/action-gate-result"
import { prisma } from "@/lib/db"
import { requireWritableFeatureWorkshop } from "@/lib/auth"
import type { Permission } from "@/lib/roles"
import { revalidatePath } from "next/cache"
import { nanoid } from "nanoid"
import { AuditLogAction } from "@/lib/audit"
import { passportTokenCreateSchema, passportTokenUpdateSchema } from "@/lib/validations/vehicle-passport"

function requireWritableWorkshop(permission: Permission) {
  return requireWritableFeatureWorkshop(permission, "vehiclePassport")
}

export async function createPassportTokenAction(vehicleId: string, data: unknown) {
  const gate = await resolveGate(() => requireWritableWorkshop("records.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  const parsed = passportTokenCreateSchema.safeParse(data)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }
  const input = parsed.data

  const vehicle = await prisma.vehicle.findFirst({
    where: { id: vehicleId, workshopId: user.workshopId },
  })
  if (!vehicle) return { error: "Araç bulunamadı" }

  const token = nanoid(32)

  const passportToken = await prisma.vehiclePassportToken.create({
    data: {
      workshopId: user.workshopId,
      vehicleId,
      token,
      label: input.label,
      expiresAt: input.expiresAt,
      showServiceHistory: input.showServiceHistory,
      showWorkOrders: input.showWorkOrders,
      showDamages: input.showDamages,
      showPhotos: input.showPhotos,
      showReminders: input.showReminders,
      showPaymentStatus: input.showPaymentStatus,
    },
  })

  await AuditLogAction(user.workshopId, user.id, "VehiclePassportToken", passportToken.id, "passport_token_created", JSON.stringify({ vehicleId, token }))

  revalidatePath(`/vehicles/${vehicleId}/passport`)
  return { success: true, token: passportToken.token }
}

export async function updatePassportTokenAction(tokenId: string, vehicleId: string, data: unknown) {
  const gate = await resolveGate(() => requireWritableWorkshop("records.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  const parsed = passportTokenUpdateSchema.safeParse(data)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }
  const input = parsed.data

  const existing = await prisma.vehiclePassportToken.findFirst({
    where: { id: tokenId, workshopId: user.workshopId, vehicleId },
  })
  if (!existing) return { error: "Pasaport token bulunamadı" }

  const updateData: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) updateData[key] = value
  }

  await prisma.vehiclePassportToken.update({
    where: { id: tokenId },
    data: updateData,
  })

  await AuditLogAction(user.workshopId, user.id, "VehiclePassportToken", tokenId, "passport_token_updated", JSON.stringify({ vehicleId, updates: input }))

  revalidatePath(`/vehicles/${vehicleId}/passport`)
  return { success: true }
}

export async function deletePassportTokenAction(tokenId: string, vehicleId: string) {
  const gate = await resolveGate(() => requireWritableWorkshop("records.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  const existing = await prisma.vehiclePassportToken.findFirst({
    where: { id: tokenId, workshopId: user.workshopId, vehicleId },
  })
  if (!existing) return { error: "Pasaport token bulunamadı" }

  await prisma.vehiclePassportToken.delete({ where: { id: tokenId } })

  await AuditLogAction(user.workshopId, user.id, "VehiclePassportToken", tokenId, "passport_token_deleted", JSON.stringify({ vehicleId }))

  revalidatePath(`/vehicles/${vehicleId}/passport`)
  return { success: true }
}
