import { NextResponse } from "next/server"
import { apiErrorResponse } from "@/lib/api-errors"
import { requireWritableWorkshop } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { branchExportFilename } from "@/lib/branches/branch-export"
import { branchExportStream, resolveBranchExportTarget } from "@/lib/branches/branch-export-db"
import { branchExportQuerySchema } from "@/lib/validations/branch"

/**
 * Şube kapatmadan önce veri indirme (#1201): tek veri kümesi, CSV akışı.
 * Kapatma action'ıyla aynı kapı — yazma kapısı, yalnız sahip, taklit yok, ana
 * şube oturumu. Her indirme bir `AuditLog` satırı bırakır (toplu kişisel veri).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user, workshop } = await requireWritableWorkshop("settings.manage")
    if (user.impersonatorAdminId) {
      return NextResponse.json({ error: "Taklit modunda şube verisi dışa aktarılamaz." }, { status: 403 })
    }
    if (user.role !== "owner") {
      return NextResponse.json({ error: "Yalnız iş yeri sahibi şube verisini dışa aktarabilir." }, { status: 403 })
    }

    const { id } = await params
    const query = branchExportQuerySchema.safeParse({
      type: new URL(request.url).searchParams.get("type"),
    })
    if (!query.success) {
      return NextResponse.json({ error: "Geçersiz dışa aktarma türü." }, { status: 400 })
    }

    const target = await resolveBranchExportTarget(
      { workshopId: workshop.id, organizationId: workshop.organizationId },
      id,
      prisma,
    )
    if (!target.ok) {
      return NextResponse.json({ error: target.error }, { status: target.status })
    }

    const dataset = query.data.type
    await prisma.auditLog.create({
      data: {
        workshopId: target.accountWorkshopId,
        actorUserId: user.id,
        entityType: "Workshop",
        entityId: target.branch.id,
        action: "branch_data_exported",
        metadataJson: JSON.stringify({ branchId: target.branch.id, branchName: target.branch.name, dataset }),
      },
    })

    const filename = branchExportFilename(target.branch.name, dataset, new Date())
    return new Response(branchExportStream(dataset, target.branch.id), {
      headers: {
        "Content-Type": "text/csv;charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    })
  } catch (err) {
    return apiErrorResponse(err)
  }
}
