"use server"

import { revalidatePath } from "next/cache"
import { requireAdminCapability } from "@/lib/admin"
import { prisma } from "@/lib/db"
import { reopenBranchTx } from "@/lib/branches/reopen-branch-db"
import { reopenBranchSchema } from "@/lib/validations/branch"

export type ReopenBranchResult = { ok: true; branchName: string } | { ok: false; error: string }

/**
 * Kapalı şubeyi yeniden açar (#1191). Yalnız destek/admin: self-servis yeniden
 * açma yoktur. Şube hakkı yetmiyorsa açık hata döner, hiçbir şey yazılmaz.
 */
export async function reopenBranch(input: unknown): Promise<ReopenBranchResult> {
  const ctx = await requireAdminCapability("manageWorkshops")
  const parsed = reopenBranchSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "Geçersiz istek." }

  let result: Awaited<ReturnType<typeof reopenBranchTx>>
  try {
    result = await prisma.$transaction((tx) =>
      reopenBranchTx(tx, {
        actorUserId: ctx.user.id,
        source: "admin",
        branchId: parsed.data.workshopId,
        restoreAccess: parsed.data.restoreAccess,
        now: new Date(),
      }),
    )
  } catch (error) {
    console.error("[reopenBranch]", error)
    return { ok: false, error: "Şube yeniden açılamadı. Lütfen tekrar deneyin." }
  }
  if (!result.ok) return { ok: false, error: result.error }

  revalidatePath("/admin", "layout")
  return { ok: true, branchName: result.branchName }
}
