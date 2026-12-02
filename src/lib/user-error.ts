import { isBranchClosedSessionError } from "@/lib/branches/branch-closed-fetch"
import { BRANCH_CLOSED_SESSION_MESSAGE, BranchClosedError } from "@/lib/branches/branch-open"

/**
 * Kullanıcıya olduğu gibi gösterilebilecek (Türkçe, bilinçli) mesaj taşıyan hata.
 * İstemci catch'leri yalnız bu sınıfın mesajını basar; yabancı hata
 * ("Failed to fetch", JSON parse, ZodError) yedek metne düşer (#1354).
 * Sunucu tarafındaki `OcrUserError` ile karıştırma.
 */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "UserFacingError"
  }
}

/**
 * Catch'te kullanıcıya gösterilecek metin: kapalı-şube kurtarma mesajı, bilinçli
 * `UserFacingError`/`BranchClosedError` mesajı, yoksa `fallback`. Yakalanan hatanın ham `.message`'ı asla.
 */
export function userErrorMessage(err: unknown, fallback: string): string {
  if (isBranchClosedSessionError(err)) return BRANCH_CLOSED_SESSION_MESSAGE
  // Kapalı şube yazma kapısının bilinçli Türkçe iletisi (branch-open döngüsü olmasın diye alt sınıf değil).
  if (err instanceof BranchClosedError) return err.message
  if (err instanceof UserFacingError && err.message.trim()) return err.message
  return fallback
}
