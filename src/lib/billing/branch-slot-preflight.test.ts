import { describe, expect, test } from "bun:test"
import type { BranchPurchaseAvailability } from "./branch-slots"
import {
  cancelPendingNote,
  exhaustedNote,
  exhaustedPanelActions,
  resumeBlockedBy,
  resumeFailedNote,
  shouldCountPendingOrders,
  type PendingCancelPreflight,
  type SlotPreflight,
} from "./branch-slot-preflight"
import { ADDON_CANCEL_ERRORS } from "@/lib/billing/addon-cancellation"
import { formatTrLongDate } from "@/lib/format-date"

const EFFECTIVE_AT = "2026-12-20T09:00:00.000Z"

function pending(overrides: Partial<PendingCancelPreflight> = {}): PendingCancelPreflight {
  return { quantity: 2, effectiveAt: EFFECTIVE_AT, resumable: true, applying: false, ...overrides }
}

function slots(purchase: BranchPurchaseAvailability, pendingCancel: PendingCancelPreflight | null = null): SlotPreflight {
  return { used: 1, limit: 1, canCreate: false, purchase, pendingCancel }
}

describe("exhaustedPanelActions (#1180)", () => {
  test("satın alınabilirken satın alma düğmesi", () => {
    expect(exhaustedPanelActions(slots("available"), false)).toEqual({ primary: "purchase", dismissLabel: "Vazgeç" })
  })

  test("geri alınabilir bekleyen iptalde yerinde geri alma", () => {
    expect(exhaustedPanelActions(slots("cancelPending", pending()), false)).toEqual({
      primary: "resume",
      dismissLabel: "Vazgeç",
    })
  })

  test("reddedilen geri almadan sonra aynı düğme yerine Paketler", () => {
    expect(exhaustedPanelActions(slots("cancelPending", pending()), true)).toEqual({
      primary: "packages",
      dismissLabel: "Vazgeç",
    })
  })

  test("uygulanmakta olan iptalde geri alma yok", () => {
    const expected = { primary: null, dismissLabel: "Kapat" }
    expect(exhaustedPanelActions(slots("cancelPending", pending({ resumable: false, applying: true })), false)).toEqual(
      expected,
    )
    // Savunma: geri alınabilir işaretli olsa bile vadesi geçmişse düğme çıkmaz.
    expect(exhaustedPanelActions(slots("cancelPending", pending({ applying: true })), false)).toEqual(expected)
  })

  test("geri alınamayan ya da bilinmeyen bekleyen iptalde yalnız Kapat", () => {
    const expected = { primary: null, dismissLabel: "Kapat" }
    expect(exhaustedPanelActions(slots("cancelPending", pending({ resumable: false })), false)).toEqual(expected)
    expect(exhaustedPanelActions(slots("cancelPending", null), false)).toEqual(expected)
  })

  test("yetkisiz kullanıcı bildirimi görse de geri alma düğmesi almaz", () => {
    expect(exhaustedPanelActions(slots("noPermission", pending()), false)).toEqual({
      primary: null,
      dismissLabel: "Vazgeç",
    })
  })

  test("şube, paketsiz ve üst sınır durumlarında birincil düğme yok", () => {
    for (const purchase of ["notAccount", "needsPackage", "maxReached"] as const) {
      expect(exhaustedPanelActions(slots(purchase, pending()), false)).toEqual({ primary: null, dismissLabel: "Vazgeç" })
    }
  })
})

describe("bekleyen ödeme yüzünden geri alma engeli (#1193)", () => {
  const blocked = () => pending({ resumeBlockedBy: "pendingOrder" })

  test("kapat-aç sonrası yeniden 'İptali geri al' değil, bekleyen ödemeye bağlantı sunulur", () => {
    expect(exhaustedPanelActions(slots("cancelPending", blocked()), false)).toEqual({
      primary: "pendingPayment",
      dismissLabel: "Vazgeç",
    })
  })

  test("sebep, ret iletisi olmadan da söylenir ve geri alma sözü verilmez", () => {
    const note = exhaustedNote(slots("cancelPending", blocked()))
    expect(note).toBe(resumeFailedNote(ADDON_CANCEL_ERRORS.pending_order_resume))
    expect(note).not.toContain("İptali geri alırsanız")
  })

  test("engel bilinmiyorsa (null, yetkisiz kullanıcı) ya da yoksa olağan akış", () => {
    expect(exhaustedPanelActions(slots("cancelPending", pending({ resumeBlockedBy: null })), false).primary).toBe("resume")
    expect(exhaustedPanelActions(slots("cancelPending", pending()), false).primary).toBe("resume")
    expect(exhaustedNote(slots("cancelPending", pending({ resumeBlockedBy: null })))).toBe(cancelPendingNote(pending()))
  })

  test("uygulanan iptal engeli aşar: düğme yok, uygulanıyor metni", () => {
    const applying = pending({ resumeBlockedBy: "pendingOrder", applying: true, resumable: false })
    expect(exhaustedPanelActions(slots("cancelPending", applying), false)).toEqual({ primary: null, dismissLabel: "Kapat" })
    expect(exhaustedNote(slots("cancelPending", applying))).toBe(cancelPendingNote(applying))
  })
})

describe("resumeBlockedBy (#1193)", () => {
  const base = { resumable: true, canManageBilling: true, isAccountWorkshop: true, pendingOrderCount: 1 }
  test("bekleyen ödeme + tüm koşullar → pendingOrder", () => {
    expect(resumeBlockedBy(base)).toBe("pendingOrder")
  })
  test("bekleyen ödeme yoksa null", () => {
    expect(resumeBlockedBy({ ...base, pendingOrderCount: 0 })).toBeNull()
  })
  test("geri alınamaz, yetkisiz ya da şube oturumunda engel bilinmez (null)", () => {
    expect(resumeBlockedBy({ ...base, resumable: false })).toBeNull()
    expect(resumeBlockedBy({ ...base, canManageBilling: false })).toBeNull()
    expect(resumeBlockedBy({ ...base, isAccountWorkshop: false })).toBeNull()
  })
  test("sayım sorgusu yalnız ucuz koşullar sağlanınca gerekir", () => {
    expect(shouldCountPendingOrders(base)).toBe(true)
    expect(shouldCountPendingOrders({ ...base, resumable: false })).toBe(false)
    expect(shouldCountPendingOrders({ ...base, canManageBilling: false })).toBe(false)
    expect(shouldCountPendingOrders({ ...base, isAccountWorkshop: false })).toBe(false)
  })
})

describe("cancelPendingNote", () => {
  test("bildirim yoksa Paketler'e yönlendirir", () => {
    expect(cancelPendingNote(null)).toBe("Bekleyen bir ek şube hakkı iptaliniz var. Ayrıntılar Ayarlar → Paketler’de.")
  })

  test("uygulanıyorsa beklemeyi söyler", () => {
    expect(cancelPendingNote(pending({ applying: true }))).toBe(
      "Ek şube hakkı iptaliniz uygulanıyor; birkaç dakika sonra tekrar deneyin.",
    )
  })

  test("geri alınabilirse yerinde geri almayı anlatır, Paketler'e göndermez (#1180)", () => {
    const note = cancelPendingNote(pending())
    expect(note).toBe(
      "Dönem sonunda iptal edilecek 2 ek şube hakkınız var; bu haklarla yeni şube açılamaz. İptali geri alırsanız haklar yenilemeye dahil olur ve yeni şube açabilirsiniz.",
    )
    expect(note).not.toContain("Paketler")
  })

  test("tek hakta tekil çekilir", () => {
    expect(cancelPendingNote(pending({ quantity: 1 }))).toBe(
      "Dönem sonunda iptal edilecek 1 ek şube hakkınız var; bu hakla yeni şube açılamaz. İptali geri alırsanız hak yenilemeye dahil olur ve yeni şube açabilirsiniz.",
    )
  })

  test("geri alınamıyorsa uygulanma tarihini verir", () => {
    const note = cancelPendingNote(pending({ resumable: false }))
    expect(note).toContain(formatTrLongDate(EFFECTIVE_AT))
    expect(note).toContain("tarihinde uygulanacak")
  })
})

describe("exhaustedNote", () => {
  test("satın alınabilirken hak doldu metni", () => {
    expect(exhaustedNote(slots("available"))).toBe(
      "Tüm şube haklarınız kullanıldı. Yeni şube için ek şube hakkı gerekir.",
    )
  })

  test("şubede ana şubeye yönlendirir", () => {
    expect(exhaustedNote(slots("notAccount"))).toBe(
      "Ana şubeden yönetilir. Ek şube hakkını ana şubenin yöneticisi satın alır.",
    )
  })

  test("bekleyen iptalde iptal metnine devreder", () => {
    expect(exhaustedNote(slots("cancelPending", pending()))).toBe(cancelPendingNote(pending()))
  })

  test("reddedilen geri almadan sonra geri alma sözü vermez (#1180)", () => {
    const note = exhaustedNote(slots("cancelPending", pending()), ADDON_CANCEL_ERRORS.pending_order_resume)
    expect(note).toBe(resumeFailedNote(ADDON_CANCEL_ERRORS.pending_order_resume))
    expect(note).not.toContain("İptali geri alırsanız")
  })

  test("yenilenen ön kontrol geri alınamaz diyorsa olağan iptal metni kalır", () => {
    const stale = pending({ resumable: false })
    expect(exhaustedNote(slots("cancelPending", stale), ADDON_CANCEL_ERRORS.period_extended)).toBe(
      cancelPendingNote(stale),
    )
  })
})

describe("resumeFailedNote (#1180)", () => {
  test("bekleyen ödemede ödemeyi tamamlama ya da iptal etme yolunu söyler", () => {
    expect(resumeFailedNote(ADDON_CANCEL_ERRORS.pending_order_resume)).toBe(
      "Bekleyen ödemenizi Ayarlar → Paketler’de tamamlayın ya da iptal edin; ardından iptali geri alabilirsiniz.",
    )
  })

  test("diğer nedenlerde geri alma sözü vermeyen genel metin", () => {
    for (const error of [ADDON_CANCEL_ERRORS.period_extended, "İptal geri alınamadı. Lütfen tekrar deneyin."]) {
      const note = resumeFailedNote(error)
      expect(note).toContain("Ayarlar → Paketler’de")
      expect(note).not.toContain("geri alabilirsiniz")
      expect(note).not.toContain("geri alırsanız")
    }
  })
})
