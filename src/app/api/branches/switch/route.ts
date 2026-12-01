import { NextResponse } from "next/server"
import { assertBranchOpenTx } from "@/lib/branches/branch-open"
import { requireAuth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { apiErrorResponse } from "@/lib/api-errors"
import { activateWorkshopForUser, findActiveMembership } from "@/lib/membership"
import { getBranchLapse, healBranchLapse } from "@/lib/billing/branch-lapse-context"
import { BRANCH_LAPSED_CODE, BRANCH_LAPSED_SWITCH_MESSAGE } from "@/lib/billing/branch-lapse"
import { getSession } from "@/lib/session"
import { switchBranchSchema } from "@/lib/validations/branch"

export async function POST(request: Request) {
  try {
    const user = await requireAuth()
    if (user.impersonatorAdminId) {
      return NextResponse.json(
        { error: "Taklit modunda şube değiştirilemez." },
        { status: 403 },
      )
    }

    const raw: unknown = await request.json()
    const parsed = switchBranchSchema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 })
    }

    const { workshopId } = parsed.data
    if (workshopId === user.workshopId) {
      // Bayat çerez (kapalı şubeyi gösteren oturum) etkin şubeyle eşitlenir (#1210).
      // Yerinde değişir: authenticatedAt/authMethod/surface damgası korunur, yoksa
      // yönetici oturum iptal kontrolü ve SSO yöntemi sıfırlanırdı.
      const session = await getSession()
      if (session.workshopId !== workshopId) {
        session.workshopId = workshopId
        session.role = user.role
        await session.save()
      }
      return NextResponse.json({ workshopId, role: user.role })
    }

    const membership = await findActiveMembership(user.id, workshopId)
    if (!membership || membership.workshop.kind !== "customer") {
      return NextResponse.json(
        { error: "Bu şubeye erişiminiz yok." },
        { status: 403 },
      )
    }
    if (membership.workshop.approvalStatus === "rejected") {
      return NextResponse.json(
        { error: "Bu şube askıya alınmış." },
        { status: 403 },
      )
    }

    // Dönemi bitmiş şube, hesap aktifken açılamaz: kullanıcı şube notuna düşmek
    // yerine baştan engellenir (#1096). Hedef id yalnız üyelik doğrulandıktan sonra okunur.
    const lapse = await getBranchLapse(workshopId)
    // Hesap aktifken kaymış şube önce onarılır (#1108); onarılamazsa 409.
    if (
      lapse.lapsedUnderActiveAccount &&
      !(await healBranchLapse(workshopId, { actorUserId: user.id, source: "branch_switch" }))
    ) {
      return NextResponse.json(
        { error: BRANCH_LAPSED_SWITCH_MESSAGE, code: BRANCH_LAPSED_CODE },
        { status: 409 },
      )
    }

    // Kapalı şubeye geçiş engellenir (#1192); kapatma ile yarışta işlem içi kapı karar verir.
    await prisma.$transaction(async (tx) => {
      await assertBranchOpenTx(tx, workshopId)
      await activateWorkshopForUser({
        userId: user.id,
        workshopId,
        role: membership.role,
        tx,
      })
    })
    // Şube geçişi yeniden kimlik doğrulaması değildir: authenticatedAt/authMethod/surface
    // damgası korunur (yoksa yönetici oturum iptal kontrolü ve SSO yöntemi sıfırlanırdı).
    // Çerez imzası/süresi/httpOnly iron-session'dan aynen gelir; `save()` mührü yeniler.
    // Oturum kimliği ayrı bir satır değil (durumsuz çerez), yani döndürülecek id yok;
    // kimlik değişmediği için session fixation riski de yok (#1229).
    const session = await getSession()
    session.workshopId = workshopId
    session.role = membership.role
    await session.save()

    return NextResponse.json({
      workshopId,
      role: membership.role,
      name: membership.workshop.name,
    })
  } catch (error) {
    return apiErrorResponse(error)
  }
}
