export const BRANCH_SWITCH_FALLBACK_ERROR = "Şube değiştirilemedi."

export type BranchSwitchResult = { ok: true } | { ok: false; message: string }

/**
 * POST /api/branches/switch; hata iletisini rotanın JSON gövdesinden okur.
 * Düz `fetch` kalır, `branchFetch`e geçirilmez: bu rota bayat kapalı-şube oturumunun
 * kurtarma yoludur ve tam o oturumda çalışmak zorundadır (#1294).
 */
export async function requestBranchSwitch(
  workshopId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<BranchSwitchResult> {
  try {
    const res = await fetchImpl("/api/branches/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workshopId }),
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => ({}))) as { error?: unknown }
    const message = typeof body.error === "string" && body.error ? body.error : BRANCH_SWITCH_FALLBACK_ERROR
    return { ok: false, message }
  } catch {
    return { ok: false, message: BRANCH_SWITCH_FALLBACK_ERROR }
  }
}
