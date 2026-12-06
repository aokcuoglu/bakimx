/**
 * Hedefin rolü ya da aktifliği değişince, BAŞKASI tarafından açılmış bekleyen
 * e-posta doğrulamasını siler (#1484). Asıl güvence onay anındaki yeniden
 * değerlendirmedir (`evaluateRequesterAuthority`); bu temizlik ekip listesinde
 * artık onaylanamayacak "bekliyor" satırı kalmasın diye aynı işlemde yapılır.
 * Üyenin kendi başlattığı (`selfInitiated`) doğrulama etkilenmez.
 */
export type PendingEmailVerificationCleanupTx = {
  memberEmailVerification: {
    deleteMany(args: { where: { userId: string; selfInitiated: false } }): Promise<unknown>
  }
}

export async function dropForeignPendingEmailVerification(
  tx: PendingEmailVerificationCleanupTx,
  userId: string
): Promise<void> {
  await tx.memberEmailVerification.deleteMany({ where: { userId, selfInitiated: false } })
}
