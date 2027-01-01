/**
 * The edit gate fails closed: the editor never reads or writes with `overrideAccess`. Every Payload
 * Local API call in its source passes `overrideAccess: false`, so access checks run as the
 * signed-in editor. Read from the syntax tree, not a regex over the source.
 *
 * It reads only direct calls, `payload.find({ ... })` or `req.payload.find({ ... })`. One through an
 * alias (`const p = req.payload`), a destructured method or `payload['find']` is not checked, so a
 * pass says nothing about those.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')

/** Payload's Local API reads and writes: each runs with access checks off unless told otherwise. */
const LOCAL_API = new Set([
  'count',
  'countGlobalVersions',
  'countVersions',
  'create',
  'delete',
  'duplicate',
  'find',
  'findByID',
  'findDistinct',
  'findGlobal',
  'findGlobalVersionByID',
  'findGlobalVersions',
  'findVersionByID',
  'findVersions',
  'restoreGlobalVersion',
  'restoreVersion',
  'update',
  'updateGlobal',
])

const nameOf = (name: ts.PropertyName): string | undefined =>
  ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined

/** `payload.find(...)` or `req.payload.find(...)`: a Local API call on a Payload instance. */
const localApiCall = (node: ts.CallExpression): string | undefined => {
  const callee = node.expression
  if (!ts.isPropertyAccessExpression(callee) || !LOCAL_API.has(callee.name.text)) return undefined
  const receiver = callee.expression
  const isPayload =
    (ts.isIdentifier(receiver) && receiver.text === 'payload') ||
    (ts.isPropertyAccessExpression(receiver) && receiver.name.text === 'payload')
  return isPayload ? callee.getText() : undefined
}

/** Why a Local API call's options may leave access checks off, or undefined when they can't. */
const accessProblem = (options: ts.Expression | undefined): string | undefined => {
  if (!options || !ts.isObjectLiteralExpression(options)) {
    return 'its options are not an object written in place'
  }
  let last = -1
  options.properties.forEach((property, index) => {
    if (
      (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) &&
      nameOf(property.name) === 'overrideAccess'
    ) {
      last = index
    }
  })
  if (last < 0) return 'no overrideAccess: false'
  const property = options.properties[last]!
  if (!ts.isPropertyAssignment(property) || property.initializer.kind !== ts.SyntaxKind.FalseKeyword) {
    return 'overrideAccess is not false'
  }
  if (options.properties.slice(last + 1).some(ts.isSpreadAssignment)) {
    return 'a spread after overrideAccess: false may undo it'
  }
  return undefined
}

/**
 * Every place in `source` that could read or write with access checks off: a Local API call whose
 * options don't end with a literal `overrideAccess: false`, and any `overrideAccess: true`. Each as
 * `file:line what`.
 */
function localApiCallsWithoutAccess(source: string, fileName: string): string[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const at = (node: ts.Node) => `${fileName}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const call = localApiCall(node)
      const problem = call ? accessProblem(node.arguments[0]) : undefined
      if (call && problem) found.push(`${at(node)} ${call}: ${problem}`)
    }
    if (
      ts.isPropertyAssignment(node) &&
      nameOf(node.name) === 'overrideAccess' &&
      node.initializer.kind === ts.SyntaxKind.TrueKeyword
    ) {
      found.push(`${at(node)} overrideAccess: true`)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

describe('the edit gate fails closed', () => {
  it('flags a Local API call that leaves access checks off or can not be read', () => {
    const source = `
      const ok = await payload.find({ collection: 'pages', overrideAccess: false, req })
      const ok2 = await req.payload.findGlobal({ slug: 'header', overrideAccess: false })
      const missing = await payload.find({ collection: 'pages', req })
      const on = await req.payload.update({ collection: 'pages', id, overrideAccess: true })
      const computed = await payload.delete({ collection: 'pages', overrideAccess: !admin })
      const passed = await payload.count(args)
      const spread = await payload.create({ overrideAccess: false, ...args })
      const nested = { options: { overrideAccess: true } }
      const unrelated = list.find((item) => item.id === id)
      const spreadFirst = await payload.create({ ...args, overrideAccess: false })
    `
    expect(localApiCallsWithoutAccess(source, 'fixture.ts')).toEqual([
      'fixture.ts:4 payload.find: no overrideAccess: false',
      'fixture.ts:5 req.payload.update: overrideAccess is not false',
      'fixture.ts:5 overrideAccess: true',
      'fixture.ts:6 payload.delete: overrideAccess is not false',
      'fixture.ts:7 payload.count: its options are not an object written in place',
      'fixture.ts:8 payload.create: a spread after overrideAccess: false may undo it',
      'fixture.ts:9 overrideAccess: true',
    ])
  })

  it('finds no such call in the editor', () => {
    const files = fs
      .readdirSync(src, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
      .map((entry) => path.join(entry.parentPath, entry.name))
    expect(files.length, 'the source was found').toBeGreaterThan(20)
    const offending = files.flatMap((file) =>
      localApiCallsWithoutAccess(fs.readFileSync(file, 'utf8'), path.relative(src, file)),
    )
    expect(offending, 'Local API calls that skip access control').toEqual([])
  })
})
