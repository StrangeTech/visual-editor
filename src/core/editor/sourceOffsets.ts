/*
 * Typing on the page shows a field's source text over the element that shows it styled. The
 * page's words and the source differ in the marks a site hides: paired asterisks that colour words,
 * spaces it trims from a line, blank lines it drops. These map between the two as plain strings; the
 * page's words come from its text nodes, with a "\n" between block-level parts (inlineText.ts).
 */

/** The page's convention for coloured words, line by line: `*words*`, never across a line break. */
const EMPHASIS = /\*[^*\n]+\*/g

const isSpace = (char: string | undefined): boolean => char !== undefined && /\s/.test(char)

/**
 * Walks the page's words and the source side by side up to `styledOffset`. A character both have is
 * passed together; an asterisk or a space only the source has is stepped over, and so is anything
 * else only the page has. Returns where each walk stopped and the source characters matched on the way.
 */
const walk = (
  styled: string,
  styledOffset: number,
  source: string,
): { i: number; j: number; matched: Set<number> } => {
  const matched = new Set<number>()
  let i = 0
  let j = 0
  while (i < styledOffset && j < source.length) {
    if (styled[i] === source[j]) {
      matched.add(j)
      i++
      j++
    } else if (source[j] === '*' || isSpace(source[j])) {
      j++
    } else {
      // A space, or words the page adds around the field (a separator after a number): its own
      i++
    }
  }
  return { i, j, matched }
}

/**
 * The offset in `source` for a point between characters of the page's words. The caret stays next
 * to the character it was placed by: before the next character when that is a letter or mark the
 * page shows (so a point at the start of coloured words lands inside them, past the opening
 * asterisk), otherwise after the previous one (so the end of coloured words or of a line lands
 * before the closing asterisk and the trimmed spaces).
 */
export const sourceOffset = (styled: string, styledOffset: number, source: string): number => {
  const offset = Math.max(0, Math.min(styledOffset, styled.length))
  const { i, j } = walk(styled, offset, source)
  if (i < offset) {
    return Math.min(j, source.length)
  }
  const next = styled[offset]
  if (next === undefined || isSpace(next)) {
    return j
  }
  // Step over what the page hides until the source reaches the character the point is before
  for (let p = j; p < source.length; p++) {
    if (source[p] === next) {
      return p
    }
    if (source[p] !== '*' && !isSpace(source[p])) {
      break
    }
  }
  return j
}

export type SourceMarks = {
  /** Each "\n": a line end, shown as ↵ while typing. */
  breaks: number[]
  /** The asterisks that colour words, by offset. */
  marks: number[]
  /** The coloured words between each pair, [start, end). */
  runs: [number, number][]
}

/** What the page's convention hides of the source: paired asterisks, their words and line ends. */
export const sourceMarks = (source: string): SourceMarks => {
  const breaks: number[] = []
  for (let k = source.indexOf('\n'); k >= 0; k = source.indexOf('\n', k + 1)) {
    breaks.push(k)
  }
  const marks: number[] = []
  const runs: [number, number][] = []
  for (const match of source.matchAll(EMPHASIS)) {
    const start = match.index
    const end = start + match[0].length - 1
    marks.push(start, end)
    runs.push([start + 1, end])
  }
  return { breaks, marks, runs }
}

/**
 * Whether the page hides the paired asterisks it is showing `source` with: true when it hides
 * them (the colouring convention), false when it shows them as typed, null when the source has no
 * pair to tell by.
 */
export const hidesMarks = (styled: string, source: string): boolean | null => {
  const { marks } = sourceMarks(source)
  if (marks.length === 0) {
    return null
  }
  const { matched } = walk(styled, styled.length, source)
  return marks.every((mark) => !matched.has(mark))
}
