import { redirect } from "next/navigation"
import { BranchClosedError } from "./branch-open"
import { CLOSED_SESSION_RECOVERY_PATH } from "./closed-session"

/**
 * `(app)` dışındaki sunucu sayfası `getAppData()`'nın kapalı şube hatasını
 * `(app)` layout kurtarmasına devreder (#1231): `getAppData().catch(redirectClosedBranchToRecovery)`.
 * Yalnız `BranchClosedError` yönlendirilir; diğer her hata (Next'in kendi
 * `NEXT_REDIRECT`/`notFound` sinyalleri dahil) dokunulmadan yeniden fırlatılır.
 */
export function redirectClosedBranchToRecovery(err: unknown): never {
  if (err instanceof BranchClosedError) redirect(CLOSED_SESSION_RECOVERY_PATH)
  throw err
}
