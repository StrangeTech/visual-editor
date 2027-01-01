/*
 * One editor per page. A site can start the page side twice: <VisualEditing> in its own bundle and
 * the script <VisualEditorScript /> loads. Two would each answer the admin and draw their own
 * outlines. They are separate copies of this code, so what is running is kept on the window.
 *
 * One for each admin address the page was given: the bridge answers that address only, so a start
 * with the wrong one never connects, and must not keep out the start that can.
 */
const STARTS = Symbol.for('strangetech.visual-editor.starts')

/** One call to start the editor; `stop` is set while it is the one running. */
type Start = { run: () => () => void; stop?: () => void }

/**
 * Runs `run` unless an editor for the same admin is already running on this page, in which case it
 * waits. When the running one is torn down (a <VisualEditing> unmounted by a client navigation),
 * the oldest one waiting starts, so the page keeps an editor as long as anything on it asked for
 * one. `run` gives the editor's teardown.
 */
export const onePerPage = (win: Window, adminOrigin: string, run: Start['run']): (() => void) => {
  const page = win as unknown as { [STARTS]?: Map<string, Start[]> }
  const byAdmin = (page[STARTS] ??= new Map())
  const starts = byAdmin.get(adminOrigin) ?? []
  byAdmin.set(adminOrigin, starts)

  const startNext = (): void => {
    const [next] = starts
    if (next && !next.stop) next.stop = next.run()
  }

  const start: Start = { run }
  starts.push(start)
  startNext()

  return () => {
    const at = starts.indexOf(start)
    if (at === -1) return
    starts.splice(at, 1)
    start.stop?.()
    startNext()
  }
}
