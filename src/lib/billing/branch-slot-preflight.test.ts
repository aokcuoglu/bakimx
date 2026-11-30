import { describe, expect, test } from "bun:test"
import type { BranchPurchaseAvailability } from "./branch-slots"
import {
  cancelPendingNote,
  exhaustedNote,
  exhaustedPanelActions,
  type PendingCancelPreflight,
  type SlotPreflight,
} from "./branch-slot-preflight"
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
    expect(note).toContain("2 ek şube hakkınız")
    expect(note).toContain("İptali geri alırsanız")
    expect(note).not.toContain("Paketler")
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
})
