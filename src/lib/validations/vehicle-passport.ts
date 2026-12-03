import { z } from "zod/v4"
import { istanbulDayStart, parseIstanbulDate, parseIstanbulDateEnd } from "@/lib/istanbul-time"

const PAST_EXPIRY_MESSAGE = "Son kullanma tarihi bugünden önce olamaz"

/** `YYYY-MM-DD` günü, `now`'ın düştüğü İstanbul gününden önceyse true (bugün geçerli). */
export function isPastIstanbulDay(value: string, now: Date = new Date()): boolean {
  const day = parseIstanbulDate(value)
  return day !== null && day.getTime() < istanbulDayStart(now).getTime()
}

const passportLabelField = z.string().max(100, "Etiket en fazla 100 karakter olabilir")

/** `YYYY-MM-DD` takvim günü ya da boş (`2026-02-31` reddedilir). */
const passportExpiryDayField = z
  .string()
  .refine((v) => v === "" || parseIstanbulDate(v) !== null, "Geçerli bir tarih giriniz")
  .refine((v) => !isPastIstanbulDay(v), PAST_EXPIRY_MESSAGE)

export const passportLinkSchema = z.object({
  label: passportLabelField,
  expiresAt: passportExpiryDayField,
  showServiceHistory: z.boolean(),
  showWorkOrders: z.boolean(),
  showDamages: z.boolean(),
  showPhotos: z.boolean(),
  showReminders: z.boolean(),
  showPaymentStatus: z.boolean(),
})

export type PassportLinkValues = z.infer<typeof passportLinkSchema>

export const passportLinkDefaults: PassportLinkValues = {
  label: "",
  expiresAt: "",
  showServiceHistory: true,
  showWorkOrders: true,
  showDamages: true,
  showPhotos: true,
  showReminders: true,
  showPaymentStatus: false,
}

/** Sunucu action/route gövdesi: boş etiket ve tarih `undefined` olarak gider. */
export function passportLinkPayload(values: PassportLinkValues) {
  const { label, expiresAt, ...visibility } = values
  return {
    label: label || undefined,
    expiresAt: expiresAt || undefined,
    ...visibility,
  }
}

const INVALID_BODY = "Geçersiz istek"
const flag = (message: string) => z.boolean({ error: message }).optional()

const flagFields = {
  showServiceHistory: flag("Hizmet geçmişi seçeneği geçersiz"),
  showWorkOrders: flag("İş emri seçeneği geçersiz"),
  showDamages: flag("Hasar seçeneği geçersiz"),
  showPhotos: flag("Fotoğraf seçeneği geçersiz"),
  showReminders: flag("Hatırlatma seçeneği geçersiz"),
  showPaymentStatus: flag("Ödeme durumu seçeneği geçersiz"),
}

const labelInput = z
  .string({ error: "Etiket geçersiz" })
  .max(100, "Etiket en fazla 100 karakter olabilir")
  .transform((v) => v.trim() || null)

const expiryInput = z
  .string({ error: "Geçerli bir tarih giriniz" })
  .transform((v, ctx) => {
    if (v === "") return null
    const end = parseIstanbulDateEnd(v)
    if (!end) {
      ctx.addIssue({ code: "custom", message: "Geçerli bir tarih giriniz" })
      return z.NEVER
    }
    if (isPastIstanbulDay(v)) {
      ctx.addIssue({ code: "custom", message: PAST_EXPIRY_MESSAGE })
      return z.NEVER
    }
    return end
  })

/** Sunucu: pasaport bağlantısı oluşturma gövdesi (istemciye güvenilmez). */
export const passportTokenCreateSchema = z.object(
  {
    label: labelInput.nullable().optional().transform((v) => v ?? null),
    expiresAt: expiryInput.nullable().optional().transform((v) => v ?? null),
    ...flagFields,
  },
  { error: INVALID_BODY },
).transform((v) => ({
  ...v,
  showServiceHistory: v.showServiceHistory ?? true,
  showWorkOrders: v.showWorkOrders ?? true,
  showDamages: v.showDamages ?? true,
  showPhotos: v.showPhotos ?? true,
  showReminders: v.showReminders ?? true,
  showPaymentStatus: v.showPaymentStatus ?? false,
}))

/** Sunucu: pasaport bağlantısı güncelleme gövdesi; verilmeyen alan değişmez. */
export const passportTokenUpdateSchema = z.object(
  {
    label: labelInput.nullable().optional(),
    isActive: z.boolean({ error: "Durum geçersiz" }).optional(),
    expiresAt: expiryInput.nullable().optional().transform((v) => (v === undefined ? undefined : (v ?? null))),
    ...flagFields,
  },
  { error: INVALID_BODY },
)
