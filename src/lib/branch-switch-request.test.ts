import { describe, expect, test } from "bun:test"
import { BRANCH_SWITCH_FALLBACK_ERROR, requestBranchSwitch } from "./branch-switch-request"

const fakeFetch = (res: Response | Error) => (async () => {
  if (res instanceof Error) throw res
  return res
}) as unknown as typeof fetch

describe("requestBranchSwitch", () => {
  test("başarıda ok döner", async () => {
    expect(await requestBranchSwitch("w1", fakeFetch(Response.json({ workshopId: "w1" })))).toEqual({ ok: true })
  })
  test("rotanın JSON hata iletisini taşır", async () => {
    const res = Response.json({ error: "Bu şubeye erişiminiz yok." }, { status: 403 })
    expect(await requestBranchSwitch("w1", fakeFetch(res))).toEqual({ ok: false, message: "Bu şubeye erişiminiz yok." })
  })
  test("JSON olmayan hatada varsayılan ileti", async () => {
    const res = new Response("boom", { status: 500 })
    expect(await requestBranchSwitch("w1", fakeFetch(res))).toEqual({ ok: false, message: BRANCH_SWITCH_FALLBACK_ERROR })
  })
  test("ağ hatasında varsayılan ileti", async () => {
    expect(await requestBranchSwitch("w1", fakeFetch(new Error("net")))).toEqual({
      ok: false,
      message: BRANCH_SWITCH_FALLBACK_ERROR,
    })
  })
  test("istek gövdesi yalnız workshopId taşır", async () => {
    let body = ""
    const f = (async (_u: unknown, init?: RequestInit) => {
      body = String(init?.body)
      return Response.json({})
    }) as unknown as typeof fetch
    await requestBranchSwitch("w9", f)
    expect(body).toBe('{"workshopId":"w9"}')
  })
})
