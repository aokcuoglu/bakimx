import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test"
import { installTransparentMock } from "@/lib/testing/transparent-mock"
import { BRANCH_CLOSED_SESSION_MESSAGE, BranchClosedError } from "@/lib/branches/branch-open"

const requireBranchAuth = mock(() => Promise.resolve({ role: "owner", workshopId: "workshop-1" }))
const findMany = mock(() => Promise.resolve([] as unknown[]))

await installTransparentMock(mock, "@/lib/auth", { requireBranchAuth }, { beforeEach, afterAll })
mock.module("@/lib/db", () => ({ prisma: { serviceOrder: { findMany } } }))

const { GET } = await import("./route")

describe("GET /api/search/orders", () => {
  beforeEach(() => {
    requireBranchAuth.mockReset()
    findMany.mockReset()
    requireBranchAuth.mockResolvedValue({ role: "owner", workshopId: "workshop-1" })
    findMany.mockResolvedValue([])
  })

  test("restricted role receives no order records", async () => {
    requireBranchAuth.mockResolvedValue({ role: "usta", workshopId: "workshop-1" })
    const response = await GET(new Request("http://localhost/api/search/orders?q=BX"))
    expect(await response.json()).toEqual({ results: [] })
    expect(findMany).not.toHaveBeenCalled()
  })

  test("stale closed-branch session -> 403 branch_closed, no home-workshop query (#1282)", async () => {
    requireBranchAuth.mockRejectedValue(new BranchClosedError(BRANCH_CLOSED_SESSION_MESSAGE))
    const response = await GET(new Request("http://localhost/api/search/orders?q=BX"))
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: BRANCH_CLOSED_SESSION_MESSAGE, code: "branch_closed" })
    expect(findMany).not.toHaveBeenCalled()
  })

  test("search stays within the current workshop and returns destinations", async () => {
    findMany.mockResolvedValue([{
      id: "order-1",
      workOrderNo: "BX-42",
      intakeForm: {
        vehicle: { plate: "34 ABC 123" },
        customer: { id: "customer-1", firstName: "Ayşe", lastName: "Yılmaz", fullName: null, companyName: null, type: "individual", phone: "555" },
      },
    }])
    const response = await GET(new Request("http://localhost/api/search/orders?q=BX"))
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ workshopId: "workshop-1" }),
      take: 8,
    }))
    expect(await response.json()).toEqual({
      results: [{ id: "order-1", label: "Araç kabul BX-42", sublabel: "34 ABC 123 · Ayşe Yılmaz" }],
    })
  })
})
