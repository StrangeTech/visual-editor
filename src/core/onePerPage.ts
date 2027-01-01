/*
 * One editor per page. A site can start the page side twice: <VisualEditing> in its own bundle and
 * the script <VisualEditorScript /> loads. Two would each answer the admin and draw their own
 * outlines. They are separate copies of this code, so what is running is kept on the window.
 */
const STARTS = Symbol.for('strangetech.visual-editor.starts')

/** One call to start the editor; `stop` is set while it is the one running. */
type Start = { run: () => (() => void) | null; stop?: () => void }

/**
 * Runs `run` unless an editor is already running on this page, in which case it waits. When the
 * running one is torn down (a <VisualEditing> unmounted by a client navigation), the oldest one
 * waiting starts, so the page keeps an editor as long as anything on it asked for one. `run` gives
 * the editor's teardown, or null when it couldn't start.
 */
export const onePerPage = (win: Window, run: Start['run']): (() => void) => {
  const page = win as unknown as { [STARTS]?: Start[] }
  const starts = (page[STARTS] ??= [])

  const startNext = (): void => {
    while (starts[0] && !starts[0].stop) {
      const stop = starts[0].run()
      if (stop) starts[0].stop = stop
      else starts.shift()
    }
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
