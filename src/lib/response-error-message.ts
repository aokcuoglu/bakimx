export const GENERIC_REQUEST_ERROR = "İşlem tamamlanamadı. Lütfen tekrar deneyin."

/** Başarısız yanıttan sunucunun `error` mesajını çıkarır; JSON yoksa genel mesaj. */
export async function responseErrorMessage(res: Response, fallback = GENERIC_REQUEST_ERROR): Promise<string> {
  try {
    const data: unknown = await res.json()
    if (data && typeof data === "object" && "error" in data) {
      const message = (data as { error: unknown }).error
      if (typeof message === "string" && message.trim()) return message
    }
  } catch {}
  return fallback
}
