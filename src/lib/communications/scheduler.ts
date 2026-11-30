import { prisma } from "@/lib/db"
import { formatTrDate, formatTrTime } from "@/lib/format-date"
import { notifyAppointmentReminder, notifyMaintenanceReminder } from "@/lib/communications/triggers"
import { appointmentDayWord } from "@/lib/communications/reminder-day"
import { ageReminderStatuses } from "@/lib/reminders/aging"
import { reminderDaysUntil } from "@/lib/reminders/dates"
import { formatReminderType } from "@/lib/reminders/format"
import { getPlanState, hasWorkshopFeature, type GatedFeature } from "@/lib/plan"

interface SchedulerResult {
  processed: number
  sent: number
  failed: number
  errors: string[]
}

async function eligibleWorkshopIds(feature: GatedFeature, workshopId?: string): Promise<string[]> {
  const workshops = await prisma.workshop.findMany({
    // #1176: kapatılmış şubeye hatırlatma gitmez.
    where: { closedAt: null, ...(workshopId ? { id: workshopId } : {}) },
    select: {
      id: true,
      planTier: true,
      subscriptionStatus: true,
      approvalStatus: true,
      trialEndsAt: true,
      liteFreeGrantedAt: true,
      currentPeriodEnd: true,
      addons: true,
    },
  })
  return workshops
    .filter((workshop) => getPlanState(workshop).hasAccess && hasWorkshopFeature(workshop, feature))
    .map((workshop) => workshop.id)
}

export async function processAppointmentReminders(workshopId?: string): Promise<SchedulerResult> {
  const result: SchedulerResult = { processed: 0, sent: 0, failed: 0, errors: [] }
  const now = new Date()

  // Kayıtlı durum yalnız oluşturma/düzenlemede hesaplanıyordu (#932); gönderimden
  // önce yaşlandır ki aşağıdaki `status === "overdue"` dalı güncel kaydı görsün.
  await ageReminderStatuses(workshopId, now)

  const workshopIds = await eligibleWorkshopIds("automatedReminders", workshopId)
  if (workshopIds.length === 0) return result
  const in24h = new Date(now.getTime() + 24 * 60 * 60 * 1000)

  const appointments = await prisma.appointment.findMany({
    where: {
      workshopId: { in: workshopIds },
      status: { in: ["scheduled", "confirmed"] },
      appointmentAt: { gte: now, lte: in24h },
      reminderStatus: { not: "sent" },
    },
    include: {
      customer: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          fullName: true,
          companyName: true,
          type: true,
          phone: true,
          email: true,
          smsConsent: true,
          whatsappConsent: true,
          emailConsent: true,
        },
      },
      vehicle: {
        select: { id: true, plate: true, brand: true, model: true },
      },
    },
  })

  for (const appointment of appointments) {
    result.processed++

    const hoursUntil = (appointment.appointmentAt.getTime() - now.getTime()) / (1000 * 60 * 60)

    const hoursBefore = hoursUntil <= 1.5 ? 1 : 24

    const lastRemindedAt = appointment.lastRemindedAt
    if (lastRemindedAt) {
      const hoursSinceLastReminder = (now.getTime() - lastRemindedAt.getTime()) / (1000 * 60 * 60)
      if (hoursBefore === 24 && hoursSinceLastReminder < 12) continue
      if (hoursBefore === 1 && hoursSinceLastReminder < 0.5) continue
    }

    const appointmentDate = formatTrDate(appointment.appointmentAt)
    const appointmentTime = formatTrTime(appointment.appointmentAt)

    try {
      await notifyAppointmentReminder(
        appointment.workshopId,
        appointment.customerId,
        appointment.vehicle?.plate || null,
        appointmentDate,
        appointmentTime,
        hoursBefore,
        appointmentDayWord(appointment.appointmentAt, now),
        appointment.id,
      )

      await prisma.appointment.update({
        where: { id: appointment.id },
        data: {
          reminderStatus: "sent",
          lastRemindedAt: now,
        },
      })

      result.sent++
    } catch (error) {
      await prisma.appointment.update({
        where: { id: appointment.id },
        data: {
          reminderStatus: "failed",
          lastRemindedAt: now,
        },
      })

      result.failed++
      result.errors.push(`Appointment ${appointment.id}: ${error instanceof Error ? error.message : "Bilinmeyen hata"}`)
    }
  }

  return result
}

export async function processMaintenanceReminders(workshopId?: string): Promise<SchedulerResult> {
  const result: SchedulerResult = { processed: 0, sent: 0, failed: 0, errors: [] }
  const workshopIds = await eligibleWorkshopIds("automatedReminders", workshopId)
  if (workshopIds.length === 0) return result

  const now = new Date()

  const reminders = await prisma.maintenanceReminder.findMany({
    where: {
      workshopId: { in: workshopIds },
      status: { in: ["upcoming", "due_soon", "overdue"] },
      preferredChannel: { not: "none" },
      reminderStatus: { not: "sent" },
    },
    include: {
      customer: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          fullName: true,
          companyName: true,
          type: true,
          phone: true,
          email: true,
          smsConsent: true,
          whatsappConsent: true,
          emailConsent: true,
        },
      },
      vehicle: {
        select: { id: true, plate: true, brand: true, model: true, mileage: true },
      },
    },
  })

  for (const reminder of reminders) {
    result.processed++

    const lastRemindedAt = reminder.lastRemindedAt
    if (lastRemindedAt) {
      const hoursSinceLastReminder = (now.getTime() - lastRemindedAt.getTime()) / (1000 * 60 * 60)
      if (hoursSinceLastReminder < 24) continue
    }

    let shouldSend = false

    if (reminder.dueDate) {
      const daysUntil = reminderDaysUntil(reminder.dueDate, now)
      const reminderDaysBefore = reminder.reminderDaysBefore ?? 7

      if (daysUntil <= reminderDaysBefore || daysUntil <= 0) {
        shouldSend = true
      }
    }

    if (reminder.dueMileage != null && reminder.vehicle?.mileage != null) {
      const kmUntil = reminder.dueMileage - reminder.vehicle.mileage
      const reminderKmBefore = reminder.reminderKmBefore ?? 1000

      if (kmUntil <= reminderKmBefore || kmUntil <= 0) {
        shouldSend = true
      }
    }

    if (reminder.status === "overdue") {
      shouldSend = true
    }

    if (!shouldSend) continue

    const dueDateStr = reminder.dueDate
      ? formatTrDate(reminder.dueDate)
      : null

    try {
      await notifyMaintenanceReminder(
        reminder.workshopId,
        reminder.customerId,
        reminder.vehicle?.plate || null,
        formatReminderType(reminder.type),
        dueDateStr,
        reminder.id,
      )

      await prisma.maintenanceReminder.update({
        where: { id: reminder.id },
        data: {
          reminderStatus: "sent",
          lastRemindedAt: now,
        },
      })

      result.sent++
    } catch (error) {
      await prisma.maintenanceReminder.update({
        where: { id: reminder.id },
        data: {
          reminderStatus: "failed",
          lastRemindedAt: now,
        },
      })

      result.failed++
      result.errors.push(`Reminder ${reminder.id}: ${error instanceof Error ? error.message : "Bilinmeyen hata"}`)
    }
  }

  return result
}
