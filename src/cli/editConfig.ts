/**
 * Source edits for `visual-editor init`, made with the site's own TypeScript compiler API
 * so the package ships no parser. Each edit is a pure function from source text to source text,
 * and leaves the text as it was when the change is already there.
 */
import type * as TS from 'typescript'

export type TypeScript = typeof TS

export type EditResult = { changed: boolean; message: string; text: string }

export const PLUGIN_IMPORT = '@strangetech/visual-editor'
export const SCRIPT_IMPORT = '@strangetech/visual-editor/editable'

const parse = (ts: TypeScript, fileName: string, text: string): TS.SourceFile =>
  ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )

/** The file's syntax errors, as `line:col message`. Empty when it parses. */
export function syntaxErrors(ts: TypeScript, fileName: string, text: string): string[] {
  const { diagnostics = [] } = ts.transpileModule(text, {
    compilerOptions: { jsx: ts.JsxEmit.Preserve },
    fileName,
    reportDiagnostics: true,
  })
  return diagnostics
    .filter((d) => d.category === ts.DiagnosticCategory.Error)
    .map((d) => {
      const where =
        d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start) : null
      const message = ts.flattenDiagnosticMessageText(d.messageText, '\n')
      return where ? `${where.line + 1}:${where.character + 1} ${message}` : message
    })
}

const splice = (text: string, start: number, end: number, insert: string): string =>
  text.slice(0, start) + insert + text.slice(end)

const lineStart = (text: string, pos: number): number => text.lastIndexOf('\n', pos - 1) + 1

const indentAt = (text: string, pos: number): string => {
  const start = lineStart(text, pos)
  return /^[ \t]*/.exec(text.slice(start))?.[0] ?? ''
}

const find = <T extends TS.Node>(node: TS.Node, test: (n: TS.Node) => n is T): T | undefined => {
  let found: T | undefined
  const visit = (n: TS.Node): void => {
    if (found) return
    if (test(n)) {
      found = n
      return
    }
    n.forEachChild(visit)
  }
  visit(node)
  return found
}

/** Adds `import { name } from 'from'` unless the file already imports it. */
export function addNamedImport(
  ts: TypeScript,
  fileName: string,
  text: string,
  name: string,
  from: string,
): string {
  const sf = parse(ts, fileName, text)
  const imports = sf.statements.filter(ts.isImportDeclaration)
  const quote = imports[0]?.moduleSpecifier.getText(sf).startsWith('"') ? '"' : "'"
  const semi = imports.length > 0 && imports.every((i) => i.getText(sf).trimEnd().endsWith(';'))
  for (const declaration of imports) {
    if (
      !ts.isStringLiteral(declaration.moduleSpecifier) ||
      declaration.moduleSpecifier.text !== from
    ) {
      continue
    }
    const clause = declaration.importClause
    const bindings = clause?.namedBindings
    if (clause && bindings && ts.isNamedImports(bindings)) {
      const existing = bindings.elements.find((e) => e.name.text === name)
      if (existing && clause.isTypeOnly) {
        // `import type { A, name }` → `import { type A, name }`: name gets a runtime binding, A stays a type
        const list = bindings.elements.map((e) => (e === existing ? e.getText(sf) : `type ${e.getText(sf)}`))
        return splice(text, clause.getStart(sf), bindings.end, `{ ${list.join(', ')} }`)
      }
      if (existing && existing.isTypeOnly) {
        // `import { type name }` → `import { name }`
        return splice(text, existing.getStart(sf), existing.end, existing.getText(sf).replace(/^type\s+/, ''))
      }
      if (existing) {
        return text
      }
      if (!clause.isTypeOnly) {
        const last = bindings.elements[bindings.elements.length - 1]
        return last
          ? splice(text, last.end, last.end, `, ${name}`)
          : splice(text, bindings.getStart(sf) + 1, bindings.getStart(sf) + 1, ` ${name} `)
      }
    }
  }
  const line = `import { ${name} } from ${quote}${from}${quote}${semi ? ';' : ''}`
  const last = imports[imports.length - 1]
  if (!last) {
    // After any directive prologue ('use server', 'use client') and leading comments
    const first = sf.statements.find(
      (s) => !(ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression)),
    )
    const at = first ? first.getStart(sf) : text.length
    return splice(text, at, at, `${line}\n\n`)
  }
  return splice(text, last.end, last.end, `\n${line}`)
}

const isCallTo = (ts: TypeScript, node: TS.Node, name: string): node is TS.CallExpression =>
  ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name

/** Adds `element` as the last item of an array or object literal's list, keeping its layout. */
const appendToList = (
  sf: TS.SourceFile,
  text: string,
  list: TS.NodeArray<TS.Node>,
  open: number,
  element: string,
): string => {
  const last = list[list.length - 1]
  if (!last) {
    return splice(text, open + 1, open + 1, element)
  }
  const multiline = text.slice(open, last.end).includes('\n')
  if (!multiline) {
    return splice(text, last.end, last.end, `, ${element}`)
  }
  const indent = indentAt(text, last.getStart(sf))
  if (list.hasTrailingComma) {
    const comma = text.indexOf(',', last.end)
    return splice(text, comma + 1, comma + 1, `\n${indent}${element},`)
  }
  return splice(text, last.end, last.end, `,\n${indent}${element}`)
}

/**
 * Adds `visualEditor()` to the `plugins` of the config passed to `buildConfig`, and its import.
 * With no options the plugin enables every collection and global that has a Live Preview URL.
 */
export function addPluginToConfig(ts: TypeScript, fileName: string, text: string): EditResult {
  const sf = parse(ts, fileName, text)
  const call = find(sf, (n): n is TS.CallExpression => isCallTo(ts, n, 'buildConfig'))
  const options = call?.arguments[0]
  if (!call || !options || !ts.isObjectLiteralExpression(options)) {
    throw new Error(`${fileName}: no buildConfig({ … }) call to add the plugin to`)
  }
  if (find(options, (n): n is TS.CallExpression => isCallTo(ts, n, 'visualEditor'))) {
    const imported = addNamedImport(ts, fileName, text, 'visualEditor', PLUGIN_IMPORT)
    return imported === text
      ? { changed: false, message: 'visualEditor() is already in plugins', text }
      : { changed: true, message: 'made the visualEditor import a value import', text: imported }
  }
  const plugin = 'visualEditor()'
  const property = options.properties.find(
    // `plugins` or a quoted 'plugins': a second key would win at runtime and drop the site's plugins
    (p) => p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === 'plugins',
  )
  // A spread that comes after plugins, or with no plugins at all, can bring the site's plugins:
  // adding a list of our own would drop them
  const spreads = options.properties.filter(ts.isSpreadAssignment)
  const lastSpread = spreads[spreads.length - 1]
  if (lastSpread && (!property || lastSpread.pos > property.pos)) {
    const base = lastSpread.expression.getText(sf)
    throw new Error(
      [
        `${fileName} spreads another config (${base}) into buildConfig, so init can't tell which plugins the site already has. Add the plugin by hand:`,
        `  import { visualEditor } from '${PLUGIN_IMPORT}'`,
        `  plugins: [...(${base}.plugins ?? []), visualEditor()],`,
        '  as the last key of the object passed to buildConfig, keeping any plugins listed there.',
      ].join('\n'),
    )
  }
  let next: string
  if (!property) {
    next = appendToList(sf, text, options.properties, options.getStart(sf), `plugins: [${plugin}]`)
  } else if (ts.isShorthandPropertyAssignment(property)) {
    next = splice(text, property.getStart(sf), property.end, `plugins: [...plugins, ${plugin}]`)
  } else if (
    ts.isPropertyAssignment(property) &&
    ts.isArrayLiteralExpression(property.initializer)
  ) {
    const array = property.initializer
    next = appendToList(sf, text, array.elements, array.getStart(sf), plugin)
  } else if (ts.isPropertyAssignment(property)) {
    const value = property.initializer
    const spread = ts.isIdentifier(value) ? value.text : `(${value.getText(sf)})`
    next = splice(text, value.getStart(sf), value.end, `[...${spread}, ${plugin}]`)
  } else {
    throw new Error(`${fileName}: plugins is a method or accessor; add visualEditor() by hand`)
  }
  return {
    changed: true,
    message: 'added visualEditor() to plugins',
    text: addNamedImport(ts, fileName, next, 'visualEditor', PLUGIN_IMPORT),
  }
}

const isElementNamed = (ts: TypeScript, node: TS.Node, name: string): boolean =>
  (ts.isJsxSelfClosingElement(node) && node.tagName.getText() === name) ||
  (ts.isJsxElement(node) && node.openingElement.tagName.getText() === name)

/** Whether the file starts with a 'use client' directive. */
export function isClientModule(ts: TypeScript, fileName: string, text: string): boolean {
  const sf = parse(ts, fileName, text)
  const first = sf.statements[0]
  return Boolean(
    first &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === 'use client',
  )
}

/** Adds `<VisualEditorScript />` as the last child of the layout's `<body>`, and its import. */
export function addScriptToLayout(ts: TypeScript, fileName: string, text: string): EditResult {
  const sf = parse(ts, fileName, text)
  if (find(sf, (n): n is TS.Node => isElementNamed(ts, n, 'VisualEditorScript'))) {
    const imported = addNamedImport(ts, fileName, text, 'VisualEditorScript', SCRIPT_IMPORT)
    return imported === text
      ? { changed: false, message: '<VisualEditorScript /> is already in <body>', text }
      : { changed: true, message: 'made the VisualEditorScript import a value import', text: imported }
  }
  if (isClientModule(ts, fileName, text)) {
    throw new Error(
      `${fileName} is a client component; <VisualEditorScript /> needs a server layout`,
    )
  }
  const body = find(
    sf,
    (n): n is TS.JsxElement =>
      ts.isJsxElement(n) && n.openingElement.tagName.getText(sf) === 'body',
  )
  if (!body) {
    throw new Error(`${fileName}: no <body> element to add <VisualEditorScript /> to`)
  }
  const close = body.closingElement.getStart(sf)
  const element = '<VisualEditorScript />'
  let next: string
  if (
    text.slice(body.openingElement.end, close).includes('\n') &&
    text.slice(lineStart(text, close), close).trim() === ''
  ) {
    const closeIndent = indentAt(text, close)
    const firstChild = body.children.find(
      (c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces),
    )
    const childIndent = firstChild ? indentAt(text, firstChild.getStart(sf)) : `${closeIndent}  `
    const at = lineStart(text, close)
    next = splice(text, at, at, `${childIndent}${element}\n`)
  } else {
    next = splice(text, close, close, element)
  }
  return {
    changed: true,
    message: 'added <VisualEditorScript /> to <body>',
    text: addNamedImport(ts, fileName, next, 'VisualEditorScript', SCRIPT_IMPORT),
  }
}

/** The lines `init` prints when it can't wrap the site's blocks itself. */
export const EDITABLE_BLOCKS_SNIPPET = [
  "Wrap the page's blocks by hand, so editors can add, move and remove its sections:",
  `  import { EditableBlocks } from '${SCRIPT_IMPORT}'`,
  '  <EditableBlocks doc={page} path="layout">',
  '    <RenderBlocks blocks={page.layout} />',
  '  </EditableBlocks>',
  '  where page is the document the route shows and layout its blocks field.',
].join('\n')

/**
 * A type checker over this one file, for its binding information: which declaration a name means
 * at a given place. Nothing else is loaded (no lib, no imports), so names from outside the file
 * resolve to their imports or to nothing.
 */
const checkerFor = (ts: TypeScript, sf: TS.SourceFile): TS.TypeChecker => {
  const host: TS.CompilerHost = {
    fileExists: (name) => name === sf.fileName,
    getCanonicalFileName: (name) => name,
    getCurrentDirectory: () => '',
    getDefaultLibFileName: () => 'lib.d.ts',
    getNewLine: () => '\n',
    getSourceFile: (name) => (name === sf.fileName ? sf : undefined),
    readFile: () => undefined,
    useCaseSensitiveFileNames: () => true,
    writeFile: () => undefined,
  }
  return ts
    .createProgram({
      host,
      options: { jsx: ts.JsxEmit.Preserve, noLib: true, noResolve: true, types: [] },
      rootNames: [sf.fileName],
    })
    .getTypeChecker()
}

/**
 * The document and field a `blocks={…}` expression reads: `page.layout`, or `layout` from
 * `const { layout } = page`. A name is read through the binding in scope where it is used,
 * and the document's name must mean the same binding there as where it was destructured; any
 * other binding gives null.
 */
const blocksSource = (
  ts: TypeScript,
  sf: TS.SourceFile,
  expression: TS.Expression,
): null | { doc: string; path: string } => {
  if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression)) {
    return { doc: expression.expression.text, path: expression.name.text }
  }
  if (!ts.isIdentifier(expression)) return null
  const checker = checkerFor(ts, sf)
  const binding = checker.getSymbolAtLocation(expression)?.valueDeclaration
  if (!binding || !ts.isBindingElement(binding) || binding.dotDotDotToken) return null
  const pattern = binding.parent
  const variable = pattern.parent
  if (
    !ts.isObjectBindingPattern(pattern) ||
    !ts.isVariableDeclaration(variable) ||
    !variable.initializer ||
    !ts.isIdentifier(variable.initializer)
  ) {
    return null
  }
  const property = binding.propertyName ?? binding.name
  if (!ts.isIdentifier(property)) return null
  const doc = variable.initializer
  const destructured = checker.getSymbolAtLocation(doc)
  const atUse = checker
    .getSymbolsInScope(expression, ts.SymbolFlags.Value)
    .find((symbol) => symbol.name === doc.text)
  if (!destructured || destructured !== atUse) return null
  return { doc: doc.text, path: property.text }
}

/**
 * Wraps the page route's `<RenderBlocks blocks={layout} />` in `<EditableBlocks doc={page}
 * path="layout">`, so the page script can mark each block as a row. Only the website
 * template's shape: one `<RenderBlocks>` in a server module, its `blocks` read from the document
 * (`page.layout`, or `layout` destructured from `page`). Anything else is left as it is, with the
 * lines to add by hand as the message.
 */
export function wrapRenderBlocks(ts: TypeScript, fileName: string, text: string): EditResult {
  const sf = parse(ts, fileName, text)
  const unchanged = (message: string): EditResult => ({ changed: false, message, text })
  const elements: (TS.JsxElement | TS.JsxSelfClosingElement)[] = []
  const wrapped: TS.Node[] = []
  const visit = (node: TS.Node, inside: boolean): void => {
    if (isElementNamed(ts, node, 'RenderBlocks')) {
      ;(inside ? wrapped : elements).push(node as TS.JsxElement | TS.JsxSelfClosingElement)
      return
    }
    const nowInside = inside || isElementNamed(ts, node, 'EditableBlocks')
    node.forEachChild((child) => visit(child, nowInside))
  }
  visit(sf, false)
  if (elements.length === 0 && wrapped.length > 0) {
    return unchanged('<RenderBlocks> is already in <EditableBlocks>')
  }
  if (elements.length !== 1 || isClientModule(ts, fileName, text)) {
    return unchanged(EDITABLE_BLOCKS_SNIPPET)
  }
  const element = elements[0]!
  const opening = ts.isJsxElement(element) ? element.openingElement : element
  const blocks = opening.attributes.properties.find(
    (p): p is TS.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText(sf) === 'blocks',
  )
  const expression =
    blocks?.initializer && ts.isJsxExpression(blocks.initializer) ? blocks.initializer.expression : undefined
  const source = expression ? blocksSource(ts, sf, expression) : null
  if (!source) {
    return unchanged(EDITABLE_BLOCKS_SNIPPET)
  }
  const start = element.getStart(sf)
  const indent = indentAt(text, start)
  const ownLine = text.slice(lineStart(text, start), start).trim() === ''
  const inner = element
    .getText(sf)
    .split('\n')
    .map((line, i) => (i === 0 ? line : `  ${line}`))
    .join('\n')
  const open = `<EditableBlocks doc={${source.doc}} path="${source.path}">`
  const wrappedText = ownLine
    ? `${open}\n${indent}  ${inner}\n${indent}</EditableBlocks>`
    : `${open}${element.getText(sf)}</EditableBlocks>`
  const next = splice(text, start, element.end, wrappedText)
  return {
    changed: true,
    message: 'wrapped <RenderBlocks> in <EditableBlocks>',
    text: addNamedImport(ts, fileName, next, 'EditableBlocks', SCRIPT_IMPORT),
  }
}
