import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test"
import { dbResponses, installGateMocks, writes } from "@/lib/testing/gate-action-mocks"
import { hashInviteToken } from "@/lib/invite"

/**
 * #1520 — kabul, daveti belirteç özetiyle de tüketir: eşzamanlı yeniden gönderme
 * belirteci döndürdüyse ESKİ belirteç kabul edemez (0 satır → "artık geçerli değil").
 */

await installGateMocks(mock, { beforeEach, afterAll })

const { acceptInviteAction } = await import("@/app/invite/[token]/actions")

const GONE = "Bu davet artık geçerli değil."
const invite = {
  id: "i1",
  workshopId: "ws-1",
  email: "yeni@example.com",
  role: "usta",
  status: "pending",
  createdByUserId: "u1",
  expiresAt: new Date(Date.now() + 86_400_000),
}

function form() {
  const fd = new FormData()
  fd.set("firstName", "Ali")
  fd.set("lastName", "Veli")
  fd.set("password", "sifre12345")
  return fd
}

function scenario() {
  dbResponses.set("invite.findUnique", () => invite)
  dbResponses.set("user.findFirst", () => ({ role: "owner", workshopId: "ws-1", team: null }))
  dbResponses.set("workshop.findUnique", () => ({ approvalStatus: "approved" }))
}

describe("davet kabulü belirteç özetiyle tüketir (#1520)", () => {
  test("updateMany filtresi tokenHash içerir; 0 satır kullanıcı oluşturmadan reddedilir", async () => {
    scenario()
    let where: { tokenHash?: string; status?: string } = {}
    dbResponses.set("invite.updateMany", (args) => {
      where = (args as { where: typeof where }).where
      return { count: 0 }
    })
    const result = await acceptInviteAction("eski-belirtec", form())
    expect(result).toEqual({ ok: false, error: GONE })
    expect(where).toMatchObject({ tokenHash: hashInviteToken("eski-belirtec"), status: "pending" })
    expect(writes).not.toContain("user.create")
    expect(writes).not.toContain("technician.create")
  })
})
