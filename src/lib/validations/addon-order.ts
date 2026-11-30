import { z } from "zod/v4"
import { ADDON_ORDER_KEYS, isPerBranchAddon } from "@/lib/billing/addon-pricing"
import { ADDON_CANCELLATION_KEYS, SELF_CANCELLABLE_ADDON_KEYS } from "@/lib/billing/addon-cancellation"
import { MAX_EXTRA_BRANCH_SLOTS } from "@/lib/billing/branch-slots"

export const addonOrderSchema = z.object({
  items: z
    .array(
      z.object({
        key: z.enum(ADDON_ORDER_KEYS),
        quantity: z.number().int("Adet tam sayı olmalı").min(1, "En az 1 adet").max(20, "En fazla 20 adet"),
      }),
    )
    .min(1, "En az bir ek özellik seçin")
    .max(3)
    .refine(
      (items) => items.every((i) => i.quantity === 1 || isPerBranchAddon(i.key)),
      "Bu ek özellik hesap başına tek adet satılır",
    )
    .refine((items) => new Set(items.map((i) => i.key)).size === items.length, "Aynı ek özellik birden fazla eklenemez"),
  method: z.enum(["card", "havale"]).default("havale"),
  invoiceTitle: z.string().min(2, "Fatura ünvanı zorunludur"),
  taxNumber: z.string().min(10, "Vergi/TC kimlik no zorunludur (en az 10 hane)"),
  taxOffice: z.string().optional().default(""),
})
export type AddonOrderValues = z.infer<typeof addonOrderSchema>

/** Dönem sonunda iptal / iptali geri alma (#1052): istemci yalnız anahtarı gönderir. */
export const addonCancelSchema = z.object({
  key: z.enum(SELF_CANCELLABLE_ADDON_KEYS, { error: "Bu ek özellik buradan iptal edilemez; destek ekibiyle görüşün." }),
})
export type AddonCancelValues = z.infer<typeof addonCancelSchema>

/** Ek şube hakkı iptali (#1122): istemci yalnız adedi gönderir; üst sınır sunucuda kilit altında hesaplanır. */
export const branchSlotCancelSchema = z.object({
  quantity: z.number().int("Adet tam sayı olmalı").min(1, "En az 1 adet").max(MAX_EXTRA_BRANCH_SLOTS),
})
export type BranchSlotCancelValues = z.infer<typeof branchSlotCancelSchema>

/** Bekleyen iptali geri alma: hesap lisansı ya da ek şube hakkı anahtarı. */
export const addonResumeSchema = z.object({
  key: z.enum(ADDON_CANCELLATION_KEYS, { error: "Geçersiz ek özellik" }),
})
