import { BRANCH_CLOSED_DIGEST } from "@/lib/branches/branch-open"

export const PREVIEW_FAILED_MESSAGE = "Önizleme yüklenemedi. Tekrar deneyin."

/**
 * Sunucu çağrısının hatası kapalı-şube reddi mi? Üretimde Next hata iletisini gizler
 * ama `digest`'i korur (#1210); `BranchClosedError` `resolveGate` tarafından çevrilmez,
 * yani action'dan fırlar (#1345).
 */
export function isBranchClosedDigestError(err: unknown): boolean {
  return err instanceof Error && (err as Error & { digest?: unknown }).digest === BRANCH_CLOSED_DIGEST
}

/**
 * Önizleme sunucu çağrısı fırlatınca gösterilecek durum (#1309). Bayat kapalı-şube
 * oturumunda (#1228) üretimde yalnız `digest` korunur; bu durumda tam sayfa kurtarma
 * başlar ve önizleme "yönlendiriliyor" gösterir, başka her hata yeniden denenebilir.
 */
export function mergePreviewFailureState(
  err: unknown,
): { status: "redirecting" } | { status: "error"; error: string } {
  if (isBranchClosedDigestError(err)) return { status: "redirecting" }
  return { status: "error", error: PREVIEW_FAILED_MESSAGE }
}
