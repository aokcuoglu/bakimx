import { isBranchClosedDigestError } from "@/lib/branches/branch-open"

// #1231: tanım `branch-open`a taşındı; mevcut içe aktarmalar için yeniden dışa verilir.
export { isBranchClosedDigestError }

export const PREVIEW_FAILED_MESSAGE = "Önizleme yüklenemedi. Tekrar deneyin."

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
