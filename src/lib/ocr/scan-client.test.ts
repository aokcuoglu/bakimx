import { afterEach, describe, expect, test } from "bun:test"
import { UserFacingError } from "@/lib/user-error"
import { ScanError, postImageScan, scanErrorPrimaryAction } from "@/lib/ocr/scan-client"

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

function respondWith(status: number, body: string) {
  globalThis.fetch = (async () => new Response(body, { status })) as unknown as typeof fetch
}

const PAYLOAD = { dataUrl: "data:image/jpeg;base64,AA==", mimeType: "image/jpeg" }

describe("postImageScan hata kodu (#1051)", () => {
  test("sunucunun makine-okur kodunu ScanError.code olarak taşır", async () => {
    respondWith(429, JSON.stringify({ error: "Bu ay ruhsat okuma hakkınız doldu.", code: "ocr_fair_use_exceeded" }))
    const err = await postImageScan("/api/smart-capture/ocr", PAYLOAD).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ScanError)
    expect(err).toBeInstanceOf(UserFacingError)
    expect((err as ScanError).message).toBe("Bu ay ruhsat okuma hakkınız doldu.")
    expect((err as ScanError).code).toBe("ocr_fair_use_exceeded")
  })

  test("kodsuz hata ve JSON olmayan gövde kodsuz kalır", async () => {
    respondWith(422, JSON.stringify({ error: "Okunamadı" }))
    const plain = (await postImageScan("/x", PAYLOAD).catch((e: unknown) => e)) as ScanError
    expect(plain.code).toBeUndefined()

    respondWith(502, "<html>Bad Gateway</html>")
    const html = (await postImageScan("/x", PAYLOAD).catch((e: unknown) => e)) as ScanError
    expect(html.code).toBeUndefined()
    expect(html.message).toBe("Sunucu beklenmedik bir yanıt döndü. Lütfen tekrar deneyin.")
  })
})

describe("scanErrorPrimaryAction — opt-in, geriye uyumlu", () => {
  const codes = ["ocr_fair_use_exceeded"] as const

  test("eşleşen kod + el ile giriş yolu → el ile gir", () => {
    expect(scanErrorPrimaryAction("ocr_fair_use_exceeded", codes, true)).toBe("manual")
  })

  test("diğer her durumda tekrar çek", () => {
    expect(scanErrorPrimaryAction("ocr_fair_use_exceeded", codes, false)).toBe("retake")
    expect(scanErrorPrimaryAction("ocr_fair_use_exceeded", undefined, true)).toBe("retake")
    expect(scanErrorPrimaryAction("other", codes, true)).toBe("retake")
    expect(scanErrorPrimaryAction(null, codes, true)).toBe("retake")
  })
})
