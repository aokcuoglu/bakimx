"use server"

import { gateOkFalse, resolveGate, type GateOkFalse } from "@/lib/action-gate-result"
import { revalidatePath } from "next/cache"
import { requireWritableWorkshop } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { BRANCH_CLOSE_ERRORS } from "@/lib/branches/close-branch"
import { closeBranchTx } from "@/lib/branches/close-branch-db"
import { closeBranchSchema } from "@/lib/validations/branch"

export type CloseBranchActionResult = { ok: true } | { ok: false; error: string } | GateOkFalse

/**
 * Self-servis şube kapatma (#1176). Yalnız iş yeri sahibi, ana şube oturumunda ve
 * taklit modunda değilken. `multiBranch` özelliği kapıya bağlanmaz: ek şube hakkı
 * iptal edilmiş hesap da şubesini kapatabilmeli. İstemci yalnız şube kimliğini
 * gönderir; kuruluş ve hesap oturumdan çözülür, engeller kilit altında yeniden sayılır.
 */
export async function closeBranchAction(input: unknown): Promise<CloseBranchActionResult> {
  const gate = await resolveGate(() => requireWritableWorkshop("settings.manage"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user, workshop } = gate.value
  if (user.impersonatorAdminId) return { ok: false, error: BRANCH_CLOSE_ERRORS.impersonating }
  if (user.role !== "owner") return { ok: false, error: BRANCH_CLOSE_ERRORS.not_owner }
  const parsed = closeBranchSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: BRANCH_CLOSE_ERRORS.not_found }

  try {
    const outcome = await prisma.$transaction((tx) =>
      closeBranchTx(tx, {
        actorUserId: user.id,
        actorRole: user.role,
        impersonating: Boolean(user.impersonatorAdminId),
        session: { workshopId: workshop.id, organizationId: workshop.organizationId },
        branchId: parsed.data.workshopId,
        now: new Date(),
      }),
    )
    if (!outcome.ok) return { ok: false, error: outcome.error }
    revalidatePath("/settings/plans")
    revalidatePath("/settings/billing")
    return { ok: true }
  } catch (err) {
    console.error("[closeBranchAction] failed:", err)
    return { ok: false, error: "Şube kapatılamadı. Lütfen tekrar deneyin." }
  }
}
