import { describe, expect, test } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { BranchManagedNotice } from "./branch-managed-notice"

describe("BranchManagedNotice (#1132)", () => {
  test("accountSwitch verilince Ana şubeye geç düğmesi çıkar", () => {
    const html = renderToStaticMarkup(
      createElement(BranchManagedNotice, { accountName: "Merkez", accountSwitch: { workshopId: "w1" } }),
    )
    expect(html).toContain("Ana şubeye geç")
    expect(html).toContain("Merkez")
  })
  test("accountSwitch yoksa veya null ise düğme çıkmaz", () => {
    for (const accountSwitch of [undefined, null]) {
      const html = renderToStaticMarkup(createElement(BranchManagedNotice, { accountName: "Merkez", accountSwitch }))
      expect(html).not.toContain("Ana şubeye geç")
      expect(html).toContain("ana şubeden (Merkez) yönetilir")
    }
  })
})
