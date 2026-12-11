export type DetailsOpener = {
  /** Opens every <details> on the page, and any the page draws until `restore`. */
  open: () => void
  /** Puts back each one it changed: its open state, and its name unless the page gave it another. */
  restore: () => void
}

type Before = { name: null | string; open: boolean }

/**
 * While editing, every <details> is open: an answer in a closed FAQ item can be seen
 * and typed, and a click on a summary opens its field rather than toggling it. An exclusive
 * accordion (`name`) keeps one item open per name, so the name is lifted while editing.
 */
export const createDetailsOpener = (doc: Document): DetailsOpener => {
  const changed = new Map<HTMLDetailsElement, Before>()
  let observer: MutationObserver | null = null

  const openOne = (details: HTMLDetailsElement): void => {
    if (changed.has(details)) {
      return
    }
    const before = { name: details.getAttribute('name'), open: details.open }
    if (before.open && before.name === null) {
      return
    }
    changed.set(details, before)
    // The name first: opening a named item would close the others of its name
    details.removeAttribute('name')
    details.open = true
  }

  const openWithin = (root: ParentNode): void => {
    if (root instanceof HTMLDetailsElement) {
      openOne(root)
    }
    for (const details of root.querySelectorAll('details')) {
      openOne(details)
    }
  }

  return {
    open: () => {
      if (observer) {
        return
      }
      openWithin(doc)
      // Items added while editing open too. An item the page's own script closes again is left
      // closed: edit mode keeps clicks from toggling one, and watching `open` would fight our writes
      observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof Element) {
              openWithin(node)
            }
          }
        }
      })
      observer.observe(doc.documentElement, { childList: true, subtree: true })
    },
    restore: () => {
      observer?.disconnect()
      observer = null
      // Close first, then give names back: a name set on an open item can close it
      for (const [details, before] of changed) {
        details.open = before.open
      }
      // The editor only ever lifts a name, so one that is here now is the page's own, given while
      // editing: it stays, as it would have without the editor
      for (const [details, before] of changed) {
        if (before.name !== null && !details.hasAttribute('name')) {
          details.setAttribute('name', before.name)
        }
      }
      changed.clear()
    },
  }
}
