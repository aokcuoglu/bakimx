import { describe, expect, test } from "bun:test"
import { classifyBranchDrift, formatDriftReport, scanOrgBranchDrift, type DriftRow } from "./branch-drift"

const FUTURE = new Date("2099-01-01T00:00:00.000Z")
const PAST = new Date("2020-01-01T00:00:00.000Z")

function row(over: Partial<DriftRow> & { id: string }): DriftRow {
  return {
    organizationId: "org1",
    createdAt: new Date("2025-01-01T00:00:00.000Z"),
    approvalStatus: "approved",
    liteFreeGrantedAt: null,
    planTier: "pro",
    subscriptionStatus: "active",
    billingCycle: "monthly",
    currentPeriodEnd: FUTURE,
    trialStartedAt: null,
    trialEndsAt: null,
    ...over,
  }
}

describe("classifyBranchDrift", () => {
  const account = row({ id: "a" })

  test("dönemi bitmiş şube + aktif hesap → onarılabilir", () => {
    const branch = row({ id: "b", currentPeriodEnd: PAST })
    const r = classifyBranchDrift({ branch, account })
    expect(r.kind).toBe("locked_healable")
    expect(r.changed).toEqual(["currentPeriodEnd"])
  })

  test("hesap ömür boyu Lite ise onarım şubeyi açmaz → onarılamaz", () => {
    const lite = row({ id: "a", liteFreeGrantedAt: PAST, planTier: "lite", subscriptionStatus: "expired", currentPeriodEnd: null })
    const branch = row({ id: "b", currentPeriodEnd: PAST })
    expect(classifyBranchDrift({ branch, account: lite }).kind).toBe("locked_unhealable")
  })

  test("şubenin kendi daha uzun dönemi kilitlemez → korunur", () => {
    const branch = row({ id: "b", currentPeriodEnd: new Date("2100-01-01T00:00:00.000Z") })
    expect(classifyBranchDrift({ branch, account }).kind).toBe("drift_not_locking")
  })

  test("birebir aynı → in_sync; aynı an farklı Date nesnesi değişiklik sayılmaz", () => {
    const branch = row({ id: "b", currentPeriodEnd: new Date(FUTURE.getTime()) })
    expect(classifyBranchDrift({ branch, account })).toEqual({ kind: "in_sync", changed: [] })
  })

  test("hesabın kendisi kilitliyse kilitli şube sayılmaz", () => {
    const locked = row({ id: "a", currentPeriodEnd: PAST })
    const branch = row({ id: "b", currentPeriodEnd: PAST, billingCycle: "yearly" })
    const r = classifyBranchDrift({ branch, account: locked })
    expect(r.kind).toBe("account_locked")
  })

  test("hesap kilitli ama şube kilitsiz kayma → hâlâ korunur", () => {
    const locked = row({ id: "a", currentPeriodEnd: PAST })
    const branch = row({ id: "b", currentPeriodEnd: FUTURE, billingCycle: "yearly" })
    expect(classifyBranchDrift({ branch, account: locked }).kind).toBe("drift_not_locking")
  })
})

describe("scanOrgBranchDrift", () => {
  test("kuruluşa göre gruplar, en eski satırı hesap seçer, kuruluşsuzu yok sayar", () => {
    const rows = [
      row({ id: "a1", createdAt: new Date("2024-01-01T00:00:00.000Z") }),
      row({ id: "b1", currentPeriodEnd: PAST }),
      row({ id: "b2" }),
      row({ id: "x", organizationId: null, currentPeriodEnd: PAST }),
      row({ id: "a2", organizationId: "org2" }),
    ]
    const reports = scanOrgBranchDrift(rows)
    expect(reports.map((r) => r.organizationId)).toEqual(["org1", "org2"])
    expect(reports[0].accountId).toBe("a1")
    expect(reports[0].branchCount).toBe(2)
    expect(reports[0].branches).toEqual([{ id: "b1", kind: "locked_healable", changed: ["currentPeriodEnd"] }])
    expect(reports[1].branches).toEqual([])
  })
})

describe("formatDriftReport", () => {
  test("kimlik + alan adı yazar, ad/e-posta/değer yazmaz; toplam satırı doğru", () => {
    const rows = [
      row({ id: "a1", createdAt: new Date("2024-01-01T00:00:00.000Z") }),
      row({ id: "b1", currentPeriodEnd: PAST }),
      row({ id: "b2", currentPeriodEnd: new Date("2100-01-01T00:00:00.000Z") }),
      { ...row({ id: "b3" }), name: "Gizli Atölye", ownerEmail: "gizli@example.com" } as DriftRow,
    ]
    const lines = formatDriftReport(scanOrgBranchDrift(rows))
    const text = lines.join("\n")
    expect(text).toContain("şube b1")
    expect(text).toContain("currentPeriodEnd")
    expect(text).not.toContain("Gizli")
    expect(text).not.toContain("gizli@")
    expect(text).not.toContain("2100")
    expect(lines.at(-1)).toBe(
      "Taranan kuruluş 1 · kilitli şube 1 (onarılabilir 1, onarılamayan 0) · hesap da kilitli 0 · kilitlemeyen kayma 1 (korunuyor)",
    )
  })
})
