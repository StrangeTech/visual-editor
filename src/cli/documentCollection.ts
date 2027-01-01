/**
 * Which collection a route reads its document from, for `visual-editor init`. It follows the
 * document's own value through the file to the Payload query that returns it, and answers only
 * when every value the document can hold comes from one named collection. Another query in the
 * file, a folder's name or a collection passed in says nothing certain, so none of them counts.
 */
import type * as TS from 'typescript'

import type { TypeScript } from './editConfig'

/** What an expression holds: a query's result, its `docs`, one document, or never a document. */
type Value = { collection: string; shape: 'doc' | 'docs' | 'result' } | 'nothing'

/** Payload's types for one collection's document. */
const DOCUMENT_TYPES = new Set(['DataFromCollectionSlug', 'RequiredDataFromCollectionSlug'])
/** Wrappers that return the function they are given, as far as its result goes. */
const CACHES = new Set(['cache', 'unstable_cache'])

/**
 * A type checker over this one file, for its binding information: which declaration a name means
 * at a given place. Nothing else is loaded (no lib, no imports), so names from outside the file
 * resolve to their imports or to nothing.
 */
export const checkerFor = (ts: TypeScript, sf: TS.SourceFile): TS.TypeChecker => {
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

/** The collection of the document `name` holds where `at` is, or null when the file doesn't say. */
export function documentCollection(
  ts: TypeScript,
  sf: TS.SourceFile,
  name: string,
  at: TS.Node,
): null | string {
  const checker = checkerFor(ts, sf)
  const reading = new Set<TS.Node>()

  /** An expression without the brackets, `as`, `satisfies` and `!` around it. */
  const bare = (expression: TS.Expression): TS.Expression =>
    ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isSatisfiesExpression(expression) ||
    ts.isNonNullExpression(expression)
      ? bare(expression.expression)
      : expression

  /** One value for several that may be held; null (not known) as soon as two differ. */
  const merge = (values: (null | Value)[]): null | Value => {
    const held = values.filter((value) => value !== 'nothing')
    const first = held[0]
    if (first === undefined) return 'nothing'
    return first !== null &&
      held.every((v) => v?.collection === first.collection && v.shape === first.shape)
      ? first
      : null
  }

  /** The collection in `X | null`, where X is one of Payload's document types. */
  const fromType = (type: TS.TypeNode | undefined): null | string => {
    if (!type) return null
    const parts = (ts.isUnionTypeNode(type) ? [...type.types] : [type]).filter(
      (part) =>
        part.kind !== ts.SyntaxKind.UndefinedKeyword &&
        !(ts.isLiteralTypeNode(part) && part.literal.kind === ts.SyntaxKind.NullKeyword),
    )
    const [part] = parts
    if (
      parts.length !== 1 ||
      !part ||
      !ts.isTypeReferenceNode(part) ||
      !ts.isIdentifier(part.typeName) ||
      !DOCUMENT_TYPES.has(part.typeName.text)
    ) {
      return null
    }
    const slug = part.typeArguments?.[0]
    return slug && ts.isLiteralTypeNode(slug) && ts.isStringLiteral(slug.literal)
      ? slug.literal.text
      : null
  }

  const fromDocs = (value: null | Value): null | Value =>
    value && value !== 'nothing' && value.shape === 'docs' ? { ...value, shape: 'doc' } : null
  const docsOf = (value: null | Value): null | Value =>
    value && value !== 'nothing' && value.shape === 'result' ? { ...value, shape: 'docs' } : null

  const functionOf = (expression: TS.Expression): null | TS.FunctionLikeDeclaration => {
    const node = bare(expression)
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return node
    if (ts.isCallExpression(node)) {
      const [inner] = node.arguments
      return ts.isIdentifier(node.expression) && CACHES.has(node.expression.text) && inner
        ? functionOf(inner)
        : null
    }
    if (!ts.isIdentifier(node)) return null
    const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration
    if (declaration && ts.isFunctionDeclaration(declaration)) return declaration
    return declaration &&
      ts.isVariableDeclaration(declaration) &&
      declaration.initializer &&
      ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const
      ? functionOf(declaration.initializer)
      : null
  }

  /** What calling a function of this file gives: every `return` of its own. */
  const fromFunction = (fn: TS.FunctionLikeDeclaration): null | Value => {
    if (!fn.body) return null
    if (!ts.isBlock(fn.body)) return read(fn.body)
    const returned: (null | Value)[] = []
    const visit = (node: TS.Node): void => {
      if (ts.isFunctionLike(node)) return
      if (ts.isReturnStatement(node)) returned.push(node.expression ? read(node.expression) : 'nothing')
      node.forEachChild(visit)
    }
    fn.body.forEachChild(visit)
    return merge(returned)
  }

  /** `payload.find({ collection: 'posts' })` and `payload.findByID(…)`, the slug written out. */
  const fromQuery = (call: TS.CallExpression): null | Value => {
    const [options] = call.arguments
    if (!ts.isPropertyAccessExpression(call.expression) || !options) return null
    const method = call.expression.name.text
    if ((method !== 'find' && method !== 'findByID') || !ts.isObjectLiteralExpression(options)) {
      return null
    }
    // A spread may replace the collection
    if (options.properties.some((p) => ts.isSpreadAssignment(p))) return null
    const slug = options.properties.find(
      (p): p is TS.PropertyAssignment =>
        ts.isPropertyAssignment(p) && p.name.getText(sf) === 'collection',
    )?.initializer
    const literal = slug && bare(slug)
    return literal && ts.isStringLiteralLike(literal)
      ? { collection: literal.text, shape: method === 'find' ? 'result' : 'doc' }
      : null
  }

  const fromBinding = (declaration: TS.Node): null | Value => {
    if (ts.isVariableDeclaration(declaration)) {
      if (!declaration.initializer) return 'nothing'
      return read(declaration.initializer)
    }
    if (!ts.isBindingElement(declaration) || declaration.dotDotDotToken) return null
    const pattern = declaration.parent
    const whole = fromBinding(pattern.parent)
    if (ts.isArrayBindingPattern(pattern)) return fromDocs(whole)
    return (declaration.propertyName ?? declaration.name).getText(sf) === 'docs' ? docsOf(whole) : null
  }

  /** A name's value: where it is declared, and every later assignment to it. */
  const fromSymbol = (symbol: TS.Symbol | undefined): null | Value => {
    const declaration = symbol?.valueDeclaration
    if (!symbol || !declaration) return null
    if (ts.isVariableDeclaration(declaration)) {
      const collection = fromType(declaration.type)
      if (collection) return { collection, shape: 'doc' }
    }
    const values = [fromBinding(declaration)]
    const visit = (node: TS.Node): void => {
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
        ts.isIdentifier(node.left) &&
        checker.getSymbolAtLocation(node.left) === symbol
      ) {
        values.push(read(node.right))
      }
      node.forEachChild(visit)
    }
    visit(sf)
    return merge(values)
  }

  const readNode = (node: TS.Expression): null | Value => {
    if (ts.isAwaitExpression(node)) return read(node.expression)
    if (node.kind === ts.SyntaxKind.NullKeyword) return 'nothing'
    if (ts.isConditionalExpression(node)) return merge([read(node.whenTrue), read(node.whenFalse)])
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind
      return operator === ts.SyntaxKind.BarBarToken ||
        operator === ts.SyntaxKind.QuestionQuestionToken
        ? merge([read(node.left), read(node.right)])
        : null
    }
    if (ts.isPropertyAccessExpression(node)) {
      return node.name.text === 'docs' ? docsOf(read(node.expression)) : null
    }
    if (ts.isElementAccessExpression(node)) return fromDocs(read(node.expression))
    if (ts.isCallExpression(node)) {
      if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'at') {
        return fromDocs(read(node.expression.expression))
      }
      const fn = functionOf(node.expression)
      return fn ? fromFunction(fn) : fromQuery(node)
    }
    if (ts.isIdentifier(node)) {
      return node.text === 'undefined' ? 'nothing' : fromSymbol(checker.getSymbolAtLocation(node))
    }
    return null
  }

  const read = (expression: TS.Expression): null | Value => {
    const node = bare(expression)
    // A value read from itself (a recursive query) is not known
    if (reading.has(node)) return null
    reading.add(node)
    const value = readNode(node)
    reading.delete(node)
    return value
  }

  const symbol = checker
    .getSymbolsInScope(at, ts.SymbolFlags.Value)
    .find((candidate) => candidate.name === name)
  const value = fromSymbol(symbol)
  // A slug with anything else in it couldn't be written as an attribute as it is
  return value && value !== 'nothing' && value.shape === 'doc' && /^[\w-]+$/.test(value.collection)
    ? value.collection
    : null
}
