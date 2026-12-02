import { z } from "zod/v4"
import { SALE_PLAN_TIERS } from "@/lib/plan"
import { ADDON_ORDER_KEYS } from "@/lib/billing/addon-pricing"
import { MAX_EXTRA_BRANCH_SLOTS } from "@/lib/billing/branch-slots"

const tier = z.enum(SALE_PLAN_TIERS)
const cycle = z.enum(["monthly", "yearly"])
// Ödeme yöntemi — eski istemciler alanı göndermezse `havale` (geriye uyumlu).
const method = z.enum(["card", "havale"]).default("havale")

// In-app: account exists; collect plan + invoice/tax info.
export const checkoutInAppSchema = z.object({
  tier,
  cycle,
  method,
  invoiceTitle: z.string().min(2, "Fatura ünvanı zorunludur"),
  taxNumber: z.string().min(10, "Vergi/TC kimlik no zorunludur (en az 10 hane)"),
  taxOffice: z.string().optional().default(""),
  // #1053: paketle aynı ödemede alınacak ek özellikler — yalnız anahtar; tutarı
  // ve uygunluğu sunucu belirler (evaluatePackageAddonSelection).
  addons: z
    .array(z.enum(ADDON_ORDER_KEYS))
    .max(ADDON_ORDER_KEYS.length)
    .refine((keys) => new Set(keys).size === keys.length, "Aynı ek özellik birden fazla eklenemez")
    .optional()
    .default([]),
  // #1121: paketle aynı ödemede eklenecek ek şube hakkı adedi — yalnız sayı;
  // uygunluğu ve tutarı sunucu belirler (evaluateFirstPurchaseBranchSlots).
  branchSlots: z
    .number({ error: "Ek şube adedi geçersiz" })
    .int("Ek şube adedi tam sayı olmalıdır")
    .min(0, "Ek şube adedi negatif olamaz")
    .max(MAX_EXTRA_BRANCH_SLOTS, `En fazla ${MAX_EXTRA_BRANCH_SLOTS} ek şube hakkı alınabilir`)
    .optional()
    .default(0),
})
export type CheckoutInAppValues = z.infer<typeof checkoutInAppSchema>
