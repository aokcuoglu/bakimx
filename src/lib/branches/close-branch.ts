import type { AppointmentStatus, Prisma, UserRole, WorkshopKind } from "@prisma/client"
import { istanbulDayStart } from "../istanbul-time"

/**
 * Self-servis şube kapatma kuralları (#1176). Saf kod: veritabanına dokunmaz,
 * yazımı `close-branch-db.ts` yapar.
 *
 * Kapatma yumuşaktır: hiçbir kayıt silinmez, şube `closedAt` alır ve kullanılan
 * şube hakkına sayılmaz. Serviste aracı ya da açık randevusu olan şube kapatılmaz.
 */

/** Bugün ve sonrası için hâlâ geçerli randevu durumları. */
export const OPEN_APPOINTMENT_STATUSES = ["scheduled", "confirmed"] as const satisfies readonly AppointmentStatus[]

/**
 * Açık randevu: araç geldi (`arrived`, gün fark etmez) ya da İstanbul'da bugün
 * veya sonrasına planlanmış/onaylanmış randevu. Dünden kalmış planlı randevu
 * kapatmayı engellemez — gelmemiştir.
 */
export function openAppointmentWhere(now: Date): Prisma.AppointmentWhereInput {
  return {
    OR: [
      { status: "arrived" },
      { status: { in: [...OPEN_APPOINTMENT_STATUSES] }, appointmentAt: { gte: istanbulDayStart(now) } },
    ],
  }
}

/** `openAppointmentWhere` ile aynı kural, tek kayıt için (testler ve arayüz). */
export function isOpenAppointment(
  appointment: { status: AppointmentStatus; appointmentAt: Date },
  now: Date,
): boolean {
  if (appointment.status === "arrived") return true
  return (
    (OPEN_APPOINTMENT_STATUSES as readonly AppointmentStatus[]).includes(appointment.status) &&
    appointment.appointmentAt.getTime() >= istanbulDayStart(now).getTime()
  )
}

export const BRANCH_CLOSE_ERRORS = {
  not_account: "Şubeler ana şubeden yönetilir.",
  not_owner: "Yalnız iş yeri sahibi şube kapatabilir.",
  impersonating: "Taklit modunda şube kapatılamaz.",
  not_found: "Şube bulunamadı.",
  is_account: "Ana şube kapatılamaz.",
  already_closed: "Bu şube zaten kapatılmış.",
  in_service: (n: number) =>
    `Şubede serviste ${n} iş emri var. Kapatmadan önce teslim edin ya da iptal edin.`,
  open_appointments: (n: number) =>
    `Şubede ${n} açık randevu var. Kapatmadan önce iptal edin ya da tamamlayın.`,
} as const

export type BranchCloseReason = keyof typeof BRANCH_CLOSE_ERRORS

export type BranchCloseEligibilityInput = {
  /** Oturumdaki atölye hesabın (ana şubenin) kendisi mi. */
  isAccountSession: boolean
  actorRole: UserRole
  impersonating: boolean
  /** Oturum atölyesinin kuruluşu; kuruluşsuz atölyenin şubesi olmaz. */
  organizationId: string | null
  accountWorkshopId: string
  branchId: string
  /** Kilitten SONRA okunmuş hedef satır; yoksa null. */
  target: { organizationId: string | null; kind: WorkshopKind; closedAt: Date | null } | null
  inServiceOrders: number
  openAppointments: number
}

export type BranchCloseEligibility =
  | { ok: true }
  | { ok: false; reason: BranchCloseReason; error: string }

function refuse(reason: Exclude<BranchCloseReason, "in_service" | "open_appointments">): BranchCloseEligibility {
  return { ok: false, reason, error: BRANCH_CLOSE_ERRORS[reason] }
}

/** Kapatmanın tüm koşulları, sabit sırayla: oturum → hedef → engeller. */
export function evaluateBranchCloseEligibility(input: BranchCloseEligibilityInput): BranchCloseEligibility {
  if (!input.isAccountSession) return refuse("not_account")
  if (input.actorRole !== "owner") return refuse("not_owner")
  if (input.impersonating) return refuse("impersonating")
  const target = input.target
  if (!target || target.kind !== "customer") return refuse("not_found")
  // Hesap atölyesi oturumun kendi kuruluşundadır; kuruluşsuz atölyede de açık ret alır.
  if (input.branchId === input.accountWorkshopId) return refuse("is_account")
  // Başka kuruluşun atölyesi var olsa da "bulunamadı" der — varlığını sızdırmaz.
  if (!input.organizationId || target.organizationId !== input.organizationId) return refuse("not_found")
  if (target.closedAt != null) return refuse("already_closed")
  if (input.inServiceOrders > 0) {
    return { ok: false, reason: "in_service", error: BRANCH_CLOSE_ERRORS.in_service(input.inServiceOrders) }
  }
  if (input.openAppointments > 0) {
    return {
      ok: false,
      reason: "open_appointments",
      error: BRANCH_CLOSE_ERRORS.open_appointments(input.openAppointments),
    }
  }
  return { ok: true }
}

export type BranchCloseUserPlanInput = {
  branchId: string
  accountWorkshopId: string
  /** Ev atölyesi (`User.workshopId`) kapatılan şube olan kullanıcılar. */
  users: {
    id: string
    username: string | null
    isActive: boolean
    teamId?: string | null
    team?: { workshopId: string } | null
    technicianId?: string | null
    technician?: { workshopId: string } | null
  }[]
  /** Bu kullanıcıların BAŞKA açık atölyelerdeki etkin üyelikleri. */
  otherMemberships: { userId: string; workshopId: string; role: UserRole; createdAt: Date }[]
}

export type BranchCloseUserPlan = {
  repoint: {
    userId: string
    workshopId: string
    role: UserRole
    clearedTeamId?: string
    clearedTechnicianId?: string
  }[]
  deactivate: string[]
}

/**
 * Ev atölyesi kapanan kullanıcılar: başka şubesi olan e-postalı kullanıcı oraya
 * taşınır (önce ana şube, yoksa en eski üyelik); yalnız bu şubeye ait olan ya da
 * kullanıcı adıyla giriş yapan kullanıcı pasiflenir. Kullanıcı adı atölye içinde
 * tekildir (`@@unique([workshopId, username])`) — taşımak çakışabilir.
 *
 * Kural (#1192, R4): kullanıcı adıyla giriş yapan kullanıcı HER ZAMAN pasiflenir,
 * taşınmaz: giriş kimliği şube giriş kodu + kullanıcı adıdır ve hedef şubede
 * `@@unique([workshopId, username])` çakışabilir; ayrıca böyle bir üyelik
 * oluşturan akış yoktur.
 *
 * Taşınan kullanıcı kapanan şubenin ekibini ve personel (teknisyen) bağını
 * kaybeder (#1504): #1499 yabancı ekibi yalnız kısıtlayıcı uygular, bağ kalırsa
 * kullanıcı yeni şubesinde kapalı şubenin kısıtlarını taşırdı. Başka atölyeye
 * ait bağlara dokunulmaz. Pasiflenen ve zaten pasif kullanıcı bağlarını korur;
 * `restoreAccess` ile yeniden açılış onları olduğu gibi geri getirir. Taşınan (ve
 * `planBranchCloseStaleLinks` ile temizlenen, başka atölyeye geçmiş) kullanıcıların
 * silinen bağları yeniden açılışta `restoreAccess` ile, mevcut duruma karşı doğrulanarak
 * geri verilir (#1511, `planBranchReopenRestores`): kimlikler denetim kaydında durur,
 * ana şubesi taşınmış kullanıcı koşullar tutarsa şubeye döner, tutmayan atlanır ve
 * nedeni `branch_reopened` kaydına yazılır.
 */
export function planBranchCloseUsers(input: BranchCloseUserPlanInput): BranchCloseUserPlan {
  const plan: BranchCloseUserPlan = { repoint: [], deactivate: [] }
  for (const user of input.users) {
    if (!user.isActive) continue
    if (user.username != null) {
      plan.deactivate.push(user.id)
      continue
    }
    const candidates = input.otherMemberships.filter(
      (m) => m.userId === user.id && m.workshopId !== input.branchId,
    )
    const target =
      candidates.find((m) => m.workshopId === input.accountWorkshopId) ??
      [...candidates].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0]
    if (target) {
      const move: BranchCloseUserPlan["repoint"][number] = {
        userId: user.id,
        workshopId: target.workshopId,
        role: target.role,
      }
      if (user.teamId && user.team?.workshopId === input.branchId) move.clearedTeamId = user.teamId
      if (user.technicianId && user.technician?.workshopId === input.branchId) {
        move.clearedTechnicianId = user.technicianId
      }
      plan.repoint.push(move)
    } else plan.deactivate.push(user.id)
  }
  return plan
}

export type BranchCloseStaleLinkUser = {
  id: string
  teamId?: string | null
  team?: { workshopId: string } | null
  technicianId?: string | null
  technician?: { workshopId: string } | null
}

export type BranchCloseClearedLink = {
  userId: string
  clearedTeamId?: string
  clearedTechnicianId?: string
}

/**
 * Ev atölyesi başka yere geçmiş (`User.workshopId` "son aktif"tir) ama kapanan
 * şubenin ekibine/personel kaydına bağlı kalan kullanıcılar (#1504): yalnız
 * kapanan şubeye ait bağ temizlenir, başka atölyeye ait bağa dokunulmaz.
 * Hiçbir bağı temizlenmeyecek kullanıcı sonuçta yer almaz.
 */
export function planBranchCloseStaleLinks(input: {
  branchId: string
  users: BranchCloseStaleLinkUser[]
}): BranchCloseClearedLink[] {
  const cleared: BranchCloseClearedLink[] = []
  for (const user of input.users) {
    const link: BranchCloseClearedLink = { userId: user.id }
    if (user.teamId && user.team?.workshopId === input.branchId) link.clearedTeamId = user.teamId
    if (user.technicianId && user.technician?.workshopId === input.branchId) {
      link.clearedTechnicianId = user.technicianId
    }
    if (link.clearedTeamId || link.clearedTechnicianId) cleared.push(link)
  }
  return cleared
}
