import { describe, expect, test } from "bun:test"
import { formatNumber } from "@/lib/format"
import { installTransparentMock } from "@/lib/testing/transparent-mock"

// Gerçek `mock.module` DEĞİL, saplama: yardımcının ürettiği dışa aktarımlar yakalanır,
// süreç geneli kayıt defterine dokunulmaz. Saf bir modül (`@/lib/format`) kullanılır.
const SPECIFIER = "@/lib/format"

function harness() {
  const state = {
    calls: 0,
    exports: {} as Record<string, unknown>,
    beforeEach: () => {},
    afterAll: () => {},
  }
  const stub = {
    module: (_specifier: string, factory: () => Record<string, unknown>) => {
      state.calls++
      state.exports = factory()
    },
  }
  const hooks = {
    beforeEach: (fn: () => void) => {
      state.beforeEach = fn
    },
    afterAll: (fn: () => void) => {
      state.afterAll = fn
    },
  }
  return { state, stub, hooks }
}

describe("installTransparentMock", () => {
  test("gerçek modülde olmayan anahtar reddedilir, mesaj belirteci ve anahtarı adlandırır", async () => {
    const { state, stub, hooks } = harness()
    const attempt = installTransparentMock(stub, SPECIFIER, { yokBoyleBirSey: () => 1 }, hooks)
    await expect(attempt).rejects.toThrow(SPECIFIER)
    await expect(
      installTransparentMock(stub, SPECIFIER, { yokBoyleBirSey: () => 1 }, hooks),
    ).rejects.toThrow("yokBoyleBirSey")
    expect(state.calls).toBe(0)
  })

  test("işlev olmayan sahte reddedilir", async () => {
    const { state, stub, hooks } = harness()
    await expect(installTransparentMock(stub, SPECIFIER, { formatNumber: 42 }, hooks)).rejects.toThrow(
      "formatNumber",
    )
    expect(state.calls).toBe(0)
  })

  test("pencere dışında gerçek, pencerede sahte, afterAll sonrası yine gerçek", async () => {
    const { state, stub, hooks } = harness()
    await installTransparentMock(stub, SPECIFIER, { formatNumber: () => "SAHTE" }, hooks)
    const exported = state.exports.formatNumber as (n: number) => string

    expect(exported(1234)).toBe(formatNumber(1234))
    state.beforeEach()
    expect(exported(1234)).toBe("SAHTE")
    state.afterAll()
    expect(exported(1234)).toBe(formatNumber(1234))
  })

  test("fake'te olmayan anahtar her zaman gerçek kalır", async () => {
    const { state, stub, hooks } = harness()
    await installTransparentMock(stub, SPECIFIER, { formatNumber: () => "SAHTE" }, hooks)
    state.beforeEach()
    expect(state.exports.formatMileage).toBeFunction()
    expect((state.exports.formatMileage as (km: number) => string)(1000)).toBe(
      (await import(SPECIFIER)).formatMileage(1000),
    )
  })
})
