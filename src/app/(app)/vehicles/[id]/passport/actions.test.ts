import { afterAll, beforeEach, expect, mock, test } from "bun:test"
import { installGateMocks, writes } from "@/lib/testing/gate-action-mocks"

/** #1388 — kapıdan sonra gelen sunucu doğrulaması: fırlatmaz, Türkçe `{ error }` döner, yazmaz. */
await installGateMocks(mock, { beforeEach, afterAll })

const { createPassportTokenAction, updatePassportTokenAction } = await import("./actions")

const bad: unknown[] = [
  { expiresAt: "2026-02-31" },
  { expiresAt: "yarın" },
  { label: "a".repeat(101) },
  { showPhotos: "evet" },
  null,
]

for (const input of bad) {
  test(`createPassportTokenAction geçersiz gövde ${JSON.stringify(input)?.slice(0, 30)} → Türkçe hata`, async () => {
    const r = await createPassportTokenAction("v1", input)
    expect(r).toHaveProperty("error")
    expect((r as { error: string }).error).not.toContain("Invalid")
    expect(writes).toEqual([])
  })
  test(`updatePassportTokenAction geçersiz gövde ${JSON.stringify(input)?.slice(0, 30)} → Türkçe hata`, async () => {
    const r = await updatePassportTokenAction("t1", "v1", input)
    expect(r).toHaveProperty("error")
    expect((r as { error: string }).error).not.toContain("Invalid")
    expect(writes).toEqual([])
  })
}
