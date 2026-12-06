import { NextResponse } from "next/server"
import { requireBranchAuth } from "@/lib/auth"
import { isCurrentUserAdmin } from "@/lib/admin"
import { apiErrorResponse } from "@/lib/api-errors"
import { prisma } from "@/lib/db"
import { generateReceiptHtml } from "@/lib/billing/receipt"
import { describeBillingOrder } from "@/lib/billing/addon-pricing"
import { isTechnicianRestrictedRole } from "@/lib/technician-route-access"
import { WORKSHOP_PUBLIC_CONTACT_SELECT, pickWorkshopPublicContact } from "@/lib/workshop-contact"

/**
 * Onaylı fatura siparişinin makbuzu (#1507).
 *
 * Erişim fatura sayfasıyla aynı sınırda (`getAccountBillingContext`): ofis
 * rolleri görür, usta/çırak/staff 403 alır. Atölye şube-güvenli kapıdan
 * (`requireBranchAuth`) gelir — bayat kapalı-şube oturumu `branch_closed` alır,
 * `User.workshopId` aynasına bakılmaz. Başka atölyenin siparişi 404'tür.
 * Platform yöneticisi her makbuzu açar.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await isCurrentUserAdmin()
    let workshopId: string | null = null
    if (!admin) {
      const user = await requireBranchAuth()
      if (isTechnicianRestrictedRole(user.role)) {
        return NextResponse.json({ error: "Bu işlem için yetkiniz yok." }, { status: 403 })
      }
      workshopId = user.workshopId
    }

    const order = await prisma.billingOrder.findFirst({
      where: { id, status: "confirmed", ...(workshopId ? { workshopId } : {}) },
      include: {
        workshop: {
          select: {
            id: true,
            name: true,
            invoiceTitle: true,
            taxNumber: true,
            taxOffice: true,
            address: true,
            settings: { select: WORKSHOP_PUBLIC_CONTACT_SELECT },
          },
        },
      },
    })
    if (!order) return new Response("Not found", { status: 404 })

    const snap = (order.billingSnapshot ?? {}) as { invoiceTitle?: string; taxNumber?: string; taxOffice?: string; address?: string }
    const described = describeBillingOrder(order)
    const html = generateReceiptHtml({
      reference: order.reference,
      lines: described.lines,
      cycleLabel: described.cycleLabel,
      amountMinor: order.amountMinor,
      confirmedAt: order.confirmedAt,
      workshopName: order.workshop.name,
      invoiceTitle: snap.invoiceTitle ?? order.workshop.invoiceTitle,
      taxNumber: snap.taxNumber ?? order.workshop.taxNumber,
      taxOffice: snap.taxOffice ?? order.workshop.taxOffice,
      address: snap.address ?? order.workshop.address,
      contact: pickWorkshopPublicContact(order.workshop.settings),
    })
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } })
  } catch (err) {
    return apiErrorResponse(err)
  }
}
