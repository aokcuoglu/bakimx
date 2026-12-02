import { z } from "zod/v4"

export const passportLinkSchema = z.object({
  label: z.string().max(100, "Etiket en fazla 100 karakter olabilir"),
  expiresAt: z
    .string()
    .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), "Geçerli bir tarih giriniz"),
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
