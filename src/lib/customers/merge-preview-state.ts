import { BRANCH_CLOSED_DIGEST } from "@/lib/branches/branch-open"

export const PREVIEW_FAILED_MESSAGE = "Önizleme yüklenemedi. Tekrar deneyin."

/**
 * Önizleme sunucu çağrısı fırlatınca gösterilecek durum (#1309). Bayat kapalı-şube
 * oturumunda (#1228) üretimde yalnız `digest` korunur; bu durumda tam sayfa kurtarma
 * başlar ve önizleme "yönlendiriliyor" gösterir, başka her hata yeniden denenebilir.
 */
export function mergePreviewFailureState(
  err: unknown,
): { status: "redirecting" } | { status: "error"; error: string } {
  const digest = err instanceof Error ? (err as Error & { digest?: string }).digest : undefined
  if (digest === BRANCH_CLOSED_DIGEST) return { status: "redirecting" }
  return { status: "error", error: PREVIEW_FAILED_MESSAGE }
}
