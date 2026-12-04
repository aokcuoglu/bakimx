/** Pasaport bağlantısının süresi dolmuş mu? Süre yoksa bağlantı hiç dolmaz. */
export function isPassportTokenExpired(
  expiresAt: Date | null | undefined,
  now: Date = new Date(),
): boolean {
  return !!expiresAt && expiresAt < now
}
