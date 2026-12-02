import { afterAll, beforeEach, expect, mock, test } from "bun:test"
import { installGateMocks, writes } from "@/lib/testing/gate-action-mocks"

/** #1388 — kapıdan sonra gelen sunucu doğrulaması: fırlatmaz, Türkçe `{ error }` döner, yazmaz. */
await installGateMocks(mock, { beforeEach, afterAll })

const { createPassportTokenAction, updatePassportTokenAction } = await import("./actions")

const bad: [unknown, string][] = [
  [{ expiresAt: "2026-02-31" }, "Geçerli bir tarih giriniz"],
  [{ expiresAt: "yarın" }, "Geçerli bir tarih giriniz"],
  [{ label: "a".repeat(101) }, "Etiket en fazla 100 karakter olabilir"],
  [{ showPhotos: "evet" }, "Fotoğraf seçeneği geçersiz"],
  [null, "Geçersiz istek"],
]

for (const [input, message] of bad) {
  test(`createPassportTokenAction geçersiz gövde ${JSON.stringify(input)?.slice(0, 30)} → ${message}`, async () => {
    expect(await createPassportTokenAction("v1", input)).toEqual({ error: message })
    expect(writes).toEqual([])
  })
  test(`updatePassportTokenAction geçersiz gövde ${JSON.stringify(input)?.slice(0, 30)} → ${message}`, async () => {
    expect(await updatePassportTokenAction("t1", "v1", input)).toEqual({ error: message })
    expect(writes).toEqual([])
  })
}
