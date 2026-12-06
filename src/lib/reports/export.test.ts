import { expect, test } from "bun:test"
import { csvLine, generateCSV, neutralizeCsvCell } from "@/lib/reports/export"

test("formül önekli hücreler ' ile öne alınır (#1201)", () => {
  for (const v of ["=1+1", "+90555", "-cmd", "@SUM(A1)", "\tx", "\rx", "\n=1+1"]) {
    expect(neutralizeCsvCell(v)).toBe(`'${v}`)
  }
  expect(neutralizeCsvCell("normal")).toBe("normal")
  expect(neutralizeCsvCell("a=b")).toBe("a=b")
})

test("düz sayılar muaf kalır (#1201)", () => {
  expect(neutralizeCsvCell("-50,00")).toBe("-50,00")
  expect(neutralizeCsvCell("12.5")).toBe("12.5")
  expect(neutralizeCsvCell("-7")).toBe("-7")
  expect(neutralizeCsvCell("-7a")).toBe("'-7a")
})

test("csvLine yalnız seçenekle nötrler ve ayraca göre tırnaklar", () => {
  expect(csvLine(["=x", "a;b", null, 3], ";")).toBe('=x;"a;b";;3')
  expect(csvLine(["=x", "a;b", null, 3], ";", { neutralizeFormulas: true })).toBe(`'=x;"a;b";;3`)
})

test("varsayılan generateCSV çıktısı değişmedi", () => {
  expect(generateCSV(["a", "b"], [["1", "x,y"], ["=2", null]])).toBe('a,b\n1,"x,y"\n=2,')
  expect(generateCSV(["a", "b"], [["1", "x;y"]], ";")).toBe('a;b\n1;"x;y"')
  expect(generateCSV(["a"], [["=1+1"]], ";", { neutralizeFormulas: true, eol: "\r\n" })).toBe("a\r\n'=1+1")
})
