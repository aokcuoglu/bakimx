import { describe, expect, test } from "bun:test"
import { searchKeyChanged } from "./search-query"

describe("searchKeyChanged", () => {
  test("sondaki ya da baştaki boşluk anahtarı değiştirmez", () => {
    expect(searchKeyChanged("ahmet", "ahmet ")).toBe(false)
    expect(searchKeyChanged(" ahmet", "ahmet")).toBe(false)
    expect(searchKeyChanged("", "   ")).toBe(false)
  })

  test("harf değişimi anahtarı değiştirir", () => {
    expect(searchKeyChanged("ahmet", "ahmed")).toBe(true)
    expect(searchKeyChanged("ahmet", "")).toBe(true)
    expect(searchKeyChanged("ahmet", "ahmet y")).toBe(true)
  })
})
