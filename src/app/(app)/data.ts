"use server"

import { cache } from "react"
import { getCurrentUser } from "@/lib/auth"
import { redirect } from "next/navigation"
import { prisma } from "@/lib/db"
import { BRANCH_CLOSED_SESSION_MESSAGE, BranchClosedError } from "@/lib/branches/branch-open"
import { UserInactiveError } from "@/lib/user-inactive"
import {
  LOGOUT_REASON_PARAM,
  SESSION_INACTIVE_REASON,
  SESSION_INVALID_REASON,
} from "@/lib/session-recovery"

export const getAppData = cache(async function getAppData() {
  const user = await getCurrentUser()
  // Düz `/login` yönlendirmesi burada SONSUZ DÖNGÜ yapar: oturum çerezi hâlâ
  // geçerli imzalı olduğu için middleware bizi /dashboard'a geri yollar.
  // `reason` middleware'e çerezi imha etmesini söyler (bkz. lib/session-recovery.ts).
  if (!user) redirect(`/login?${LOGOUT_REASON_PARAM}=${SESSION_INVALID_REASON}`)
  // #1210: bayat sekme (çerez kapatılmış şubeyi gösteriyor, kimlik ev atölyesine düştü)
  // sessizce başka şubenin verisini göstermez. Yumuşak gezinmede layout yeniden
  // render olmaz; hata sınırı (BRANCH_CLOSED digest) tam yükleme ile layout'un
  // kurtarmasına yollar. Sayfadan yönlendirme YOK: sert yüklemede layout karar verir.
  if (user.staleClosedSession) throw new BranchClosedError(BRANCH_CLOSED_SESSION_MESSAGE)

  const workshop = await prisma.workshop.findUnique({
    where: { id: user.workshopId },
  })
  // #1176/#1210: kapatılmış şubede sayfa açılmaz; pasif hesap dahil — "devre dışı"
  // yanıltıcı olurdu, layout planlayıcısı doğru çıkış/geçiş kararını verir.
  if (workshop?.closedAt) throw new BranchClosedError()
  // Deactivated seats lose page access immediately (mirrors requireAuth).
  // Taklitte (#1230) login yönlendirmesi yöneticinin oturumunu kapatırdı: fırlat, hata
  // sınırı tam yükleme ile layout'un bilgi ekranına yollar; sayfa verisi yüklenmez.
  if (!user.isActive && user.impersonatorAdminId) throw new UserInactiveError()
  if (!user.isActive) redirect(`/login?${LOGOUT_REASON_PARAM}=${SESSION_INACTIVE_REASON}`)

  return { user, workshop }
})
