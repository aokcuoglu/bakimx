import { describe, expect, test } from "bun:test"
import {
  NON_TERMINAL_PROCUREMENT_STATUSES,
  OPEN_PROCUREMENT_PARTNER_STATUSES,
  TERMINAL_PROCUREMENT_STATUSES,
} from "./types"

describe("açık tedarik durumları (#1200)", () => {
  test("süpürmenin izlediği durumlar terminal olmayanlardır", () => {
    expect(NON_TERMINAL_PROCUREMENT_STATUSES).toEqual(["REQUESTED", "CONFIRMED", "SHIPPED"])
    for (const status of NON_TERMINAL_PROCUREMENT_STATUSES) {
      expect(TERMINAL_PROCUREMENT_STATUSES.has(status)).toBe(false)
    }
  })

  test("şube kapatma uyarısı INITIATING'i sayar; FAILED ve terminal durumları saymaz", () => {
    expect(OPEN_PROCUREMENT_PARTNER_STATUSES).toEqual(["INITIATING", "REQUESTED", "CONFIRMED", "SHIPPED"])
    for (const status of ["FAILED", "COMPLETED", "CANCELLED"]) {
      expect(OPEN_PROCUREMENT_PARTNER_STATUSES).not.toContain(status)
    }
  })
})
