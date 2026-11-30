import { expect, test } from "bun:test"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import ts from "typescript"

const SRC = join(import.meta.dir, "..")

function sourceFiles(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) sourceFiles(path, files)
    else if (/\.tsx?$/.test(entry) && !entry.endsWith(".d.ts")) files.push(path)
  }
  return files
}

/**
 * Toplu yeniden adlandırma, `revalidatePath(...)` satırını fonksiyonun kendi
 * adına çevirip sonsuz özyineleme üretti (#1107: `revalidateMembers` ilk
 * satırda kendini çağırıyordu, her ekip action'ı DB'ye yazdıktan sonra
 * "Maximum call stack size exceeded" döndü). Dar kapı: gövdesinin İLK ifadesi
 * koşulsuz kendi adını çağıran fonksiyon.
 */
function findSelfCallingFunctions(source: string): string[] {
  const sf = ts.createSourceFile("f.tsx", source, ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const check = (name: string | undefined, body: ts.Node | undefined) => {
    if (!name || !body || !ts.isBlock(body)) return
    const first = body.statements[0]
    if (
      first &&
      ts.isExpressionStatement(first) &&
      ts.isCallExpression(first.expression) &&
      ts.isIdentifier(first.expression.expression) &&
      first.expression.expression.text === name
    ) {
      found.push(name)
    }
  }
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node)) check(node.name?.text, node.body)
    else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      check(node.name.text, node.initializer.body)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

test("tarayıcı özyinelemeli gövdeyi yakalar, normal çağrıyı yakalamaz", () => {
  expect(findSelfCallingFunctions("function a() { a(); b() }")).toEqual(["a"])
  expect(findSelfCallingFunctions("const a = () => { a() }")).toEqual(["a"])
  expect(findSelfCallingFunctions("function a() { b(); a() }")).toEqual([])
  expect(findSelfCallingFunctions("function a() { if (x) a() }")).toEqual([])
})

test("hiçbir fonksiyon gövdesini kendini çağırarak başlatmaz (#1107)", () => {
  const offenders: string[] = []
  for (const file of sourceFiles(SRC)) {
    for (const name of findSelfCallingFunctions(readFileSync(file, "utf8"))) {
      offenders.push(`${relative(SRC, file)}: ${name}`)
    }
  }
  expect(offenders).toEqual([])
})
