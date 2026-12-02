import { NextResponse } from "next/server"
import { getCurrentUserWithWorkshop, requireWritableFeatureWorkshop } from "@/lib/auth"
import { apiErrorResponse } from "@/lib/api-errors"
import { prisma } from "@/lib/db"
import { activateWorkshopForUser, ensureMembership } from "@/lib/membership"
import { ensureWorkshopOrganizationTx } from "@/lib/billing/branch-organization"
import { isLoginCodeConflict, workshopCodeCandidate } from "@/lib/workshop-code"
import { resolveBillingAccount } from "@/lib/billing/account"
import {
  BranchSlotsExhaustedError,
  branchPurchaseAvailability,
  evaluateBranchSlots,
  pendingBranchSlotCancellation,
  pendingBranchSlotCancelNotice,
} from "@/lib/billing/branch-slots"
import { resumeBlockedBy, shouldCountPendingOrders } from "@/lib/billing/branch-slot-preflight"
import { getBranchSlotUsage } from "@/lib/billing/branch-slot-usage"
import { actorCan } from "@/lib/roles"
import { assertCan } from "@/lib/rbac"
import { createBranchSchema } from "@/lib/validations/branch"
import { moveSessionToWorkshop } from "@/lib/session-workshop"

const MAX_LOGIN_CODE_RETRIES = 5

export async function POST(request: Request) {
  try {
    const { user, workshop } = await requireWritableFeatureWorkshop(
      "settings.manage",
      "multiBranch",
    )
    if (user.impersonatorAdminId) {
      return NextResponse.json(
        { error: "Taklit modunda şube oluşturulamaz." },
        { status: 403 },
      )
    }
    if (user.role !== "owner") {
      return NextResponse.json(
        { error: "Yalnız iş yeri sahibi yeni şube oluşturabilir." },
        { status: 403 },
      )
    }

    const raw: unknown = await request.json()
    const parsed = createBranchSchema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Geçersiz şube bilgileri.", details: parsed.error.flatten() },
        { status: 400 },
      )
    }
    const data = parsed.data

    const source = await prisma.workshop.findUnique({
      where: { id: workshop.id },
      select: {
        id: true,
        name: true,
        planTier: true,
        subscriptionStatus: true,
        approvalStatus: true,
        trialStartedAt: true,
        trialEndsAt: true,
        liteFreeGrantedAt: true,
        billingCycle: true,
        currentPeriodEnd: true,
        bakimxDiscountBps: true,
        email: true,
        settings: {
          select: {
            weekdayStart: true,
            weekdayEnd: true,
            weekdayWorkingDays: true,
            weekendStart: true,
            weekendEnd: true,
            weekendWorkingDays: true,
          },
        },
      },
    })
    if (!source) {
      return NextResponse.json({ error: "Kaynak iş yeri bulunamadı." }, { status: 404 })
    }

    let created: { id: string; name: string; loginCode: string } | null = null

    for (let attempt = 0; attempt < MAX_LOGIN_CODE_RETRIES; attempt++) {
      const loginCode = workshopCodeCandidate(data.name, attempt)
      try {
        created = await prisma.$transaction(async (tx) => {
          // Kuruluş işlem içinde, kaynak satır kilidiyle okunur/oluşturulur (#1095): işlem
          // dışı bayat değer eşzamanlı iki ilk-şube isteğinde iki ayrı kuruluş açıyordu.
          const organizationId = await ensureWorkshopOrganizationTx(tx, source.id, source.name)

          // Plan alanları ve ek özellikler hesap atölyesinden devralınır (#1050);
          // hesap satırı kilitli okunur, böylece eşzamanlı iki istek son hakkı paylaşamaz.
          const { accountWorkshopId } = await resolveBillingAccount(
            { id: source.id, organizationId },
            tx,
          )
          await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${accountWorkshopId} FOR UPDATE`
          const account = await tx.workshop.findUnique({
            where: { id: accountWorkshopId },
            select: {
              planTier: true,
              subscriptionStatus: true,
              trialStartedAt: true,
              trialEndsAt: true,
              liteFreeGrantedAt: true,
              billingCycle: true,
              currentPeriodEnd: true,
              bakimxDiscountBps: true,
              addons: true,
              extraBranchSlots: true,
              paidBranchSlots: true,
              addonCancellations: true,
            },
          })
          if (!account) throw new Error("WORKSHOP_MISSING")
          // Sayım kilitten SONRA okunur: kilit öncesi sayım eşzamanlı iki isteği geçirirdi.
          const customerWorkshopCount = await tx.workshop.count({
            where: { organizationId, kind: "customer", closedAt: null },
          })
          const slots = evaluateBranchSlots({
            customerWorkshopCount,
            extraBranchSlots: account.extraBranchSlots,
            isTrialing: account.subscriptionStatus === "trialing",
            // Dönem sonunda kapanacak ücretli haklarla yeni şube açılmaz (#1122).
            pendingCancelledSlots: pendingBranchSlotCancellation(account),
          })
          if (!slots.canCreate) {
            // Bekleyen iptal varsa hata satın almaya değil Ayarlar → Paketler'e yönlendirir (#1175).
            // Şubede iptal yönetilemez: eski kod ve metin korunur.
            const isAccountWorkshop = accountWorkshopId === source.id
            throw new BranchSlotsExhaustedError(
              slots.used,
              slots.limit,
              isAccountWorkshop
                ? pendingBranchSlotCancelNotice({ isAccountWorkshop, ...account, now: new Date() })
                : null,
              // Şube oturumunda bildirim null kalır (eski kod/metin); sayım yine tek kuralla görünür.
              pendingBranchSlotCancellation(account),
            )
          }

          const branch = await tx.workshop.create({
            data: {
              loginCode,
              name: data.name,
              phone: data.phone,
              city: data.city,
              district: data.district || null,
              address: data.address,
              email: source.email,
              organizationId,
              planTier: account.planTier,
              subscriptionStatus: account.subscriptionStatus,
              approvalStatus: "approved",
              trialStartedAt: account.trialStartedAt,
              trialEndsAt: account.trialEndsAt,
              liteFreeGrantedAt: account.liteFreeGrantedAt,
              billingCycle: account.billingCycle,
              currentPeriodEnd: account.currentPeriodEnd,
              bakimxDiscountBps: account.bakimxDiscountBps,
              extraSeats: 0,
              extraVinQuota: 0,
              extraBranchSlots: 0,
              paidBranchSlots: 0,
              // Ek özellikler hesap başınadır (#829); yeni şube hesap atölyesinin açık ek
              // özelliklerini devralır. Katalog kotası hesap genelinde sayılır
              // (`resolveWorkshopQuotaContext`): extraVinQuota 0 kalır, toplam kapsar.
              addons: account.addons,
              onboardingProfile: {
                status: "completed",
                sector: data.sector,
                businessFeatures: data.businessFeatures,
                teamSize: data.teamSize,
                selectedModules: data.selectedModules,
                setupPreference: data.setupPreference,
              },
              settings: {
                create: {
                  weekdayStart: source.settings?.weekdayStart ?? "09:00",
                  weekdayEnd: source.settings?.weekdayEnd ?? "18:00",
                  weekdayWorkingDays: source.settings?.weekdayWorkingDays ?? "1,2,3,4,5",
                  weekendStart: source.settings?.weekendStart ?? "09:00",
                  weekendEnd: source.settings?.weekendEnd ?? "18:00",
                  weekendWorkingDays: source.settings?.weekendWorkingDays ?? "",
                },
              },
            },
            select: { id: true, name: true, loginCode: true },
          })

          // Kaynak atölyedeki koltuk korunur; değiştirici ana atölyeye dönebilsin (#900).
          await ensureMembership({
            userId: user.id,
            workshopId: source.id,
            role: "owner",
            tx,
          })
          await activateWorkshopForUser({
            userId: user.id,
            workshopId: branch.id,
            role: "owner",
            tx,
          })

          return branch
        })
        break
      } catch (error) {
        if (isLoginCodeConflict(error) && attempt < MAX_LOGIN_CODE_RETRIES - 1) continue
        throw error
      }
    }

    if (!created) {
      return NextResponse.json({ error: "Şube oluşturulamadı." }, { status: 500 })
    }

    // Yeni şubeye geçiş yeniden giriş değildir: damgalar korunur (#1264).
    await moveSessionToWorkshop(created.id, "owner")

    return NextResponse.json(
      { workshop: created },
      { status: 201 },
    )
  } catch (error) {
    if (error instanceof BranchSlotsExhaustedError) {
      return NextResponse.json(
        { error: error.message, code: error.code, resumable: error.resumable },
        { status: 409 },
      )
    }
    return apiErrorResponse(error)
  }
}

/**
 * Şube sihirbazının ön kontrolü: kullanılan/limit, hak bittiğinde satın alma yolu ve
 * bekleyen ek şube iptali (#1175).
 * Salt okunur; atölye ve hesap oturumdan çözülür, istemci id'si almaz.
 */
export async function GET() {
  try {
    const { user, workshop } = await getCurrentUserWithWorkshop()
    // POST ile aynı yetki kapısı: teknisyen hak durumunu okuyamaz (sihirbaz 403'te açık kapı kalır).
    assertCan(user, "settings.manage")
    const usage = await getBranchSlotUsage(workshop)
    const purchase = branchPurchaseAvailability({
      isAccountWorkshop: usage.isAccountWorkshop,
      hasPaidPeriod: usage.hasPaidPeriod,
      canPurchase: actorCan(user, "billing.manage"),
      maxPurchasable: usage.maxPurchasable,
      // Bekleyen ek şube iptali varken satın alma önerilmez; sunucu onu reddeder (#1175).
      pendingCancel: usage.pendingCancel,
      pendingCancelApplying: usage.pendingCancelNotice?.applying === true,
    })
    const notice = usage.pendingCancelNotice
    // Geri almayı engelleyen bekleyen ödeme (#1193): `resumeAddon` ile aynı kapsam (bu atölye).
    // Kapat-aç sonrası sihirbaz aynı reddedilecek "İptali geri al"ı yeniden sunmasın diye ön kontrol
    // söyler; yalnız geri alma yetkisi olan hesap atölyesi için hesaplanır, okuma yolunda
    // süresi dolmuş sipariş serbest bırakılmaz.
    const blockGate = {
      resumable: notice?.resumable === true,
      canManageBilling: actorCan(user, "billing.manage"),
      isAccountWorkshop: usage.isAccountWorkshop,
    }
    const resumeBlocked = resumeBlockedBy({
      ...blockGate,
      // Sorgu yalnız ucuz koşullar sağlanınca koşar.
      pendingOrderCount: shouldCountPendingOrders(blockGate)
        ? await prisma.billingOrder.count({ where: { workshopId: workshop.id, status: "pending_payment" } })
        : 0,
    })
    return NextResponse.json({
      used: usage.used,
      limit: usage.limit,
      remaining: usage.remaining,
      canCreate: usage.canCreate,
      purchase,
      pendingCancel: notice
        ? {
            quantity: notice.quantity,
            effectiveAt: notice.effectiveAt.toISOString(),
            resumable: notice.resumable,
            applying: notice.applying,
            resumeBlockedBy: resumeBlocked,
          }
        : null,
    })
  } catch (error) {
    return apiErrorResponse(error)
  }
}
