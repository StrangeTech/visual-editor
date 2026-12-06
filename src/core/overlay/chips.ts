import type { IconName } from '../icons'
import type { PveBlockOps, PveOverlayStrings } from '../protocol'

import { iconElement } from '../icons'
import { DEFAULT_OVERLAY_STRINGS } from '../protocol'
import { placeTag } from './index'

export type RowChipAction =
  | 'add-above'
  | 'add-below'
  | 'copy'
  | 'duplicate'
  | 'edit'
  | 'paste-below'
  | 'remove'
  | 'show-in-layout'

/** Block ops plus the row-level affordances: edit and reveal, and a section's copy and paste. */
export type RowChipOptions = PveBlockOps & {
  /** A whole section, which can be copied. */
  copy?: boolean
  edit: boolean
  /** A copy is held and may go below this section. */
  paste?: boolean
  reveal: boolean
}

/** What the tag says, and whether it carries the section's actions (the edit view) or only names it. */
export type RowChipLabel = {
  actions: boolean
  name: string
  /** Two digits: the section's place on the page. */
  number: string
}

export type RowChipCallbacks = {
  onAction: (action: RowChipAction) => void
  onDragStart: (event: PointerEvent) => void
  /** The tag's own button in the full-screen view: select the section it names. */
  onSelect?: () => void
}

type ChipControl = 'drag' | RowChipAction

/**
 * Shown as an icon alone, named and with a tooltip: the edit view's tag already fills the preview's
 * width with its worded actions, and two more words pushed it past the edge.
 */
const ICON_ONLY = new Set<ChipControl>(['copy', 'paste-below'])

const ICON: Record<ChipControl, IconName> = {
  'add-above': 'add-above',
  'add-below': 'add-below',
  copy: 'copy',
  drag: 'grip',
  duplicate: 'duplicate',
  edit: 'edit',
  'paste-below': 'paste',
  remove: 'remove',
  'show-in-layout': 'show-in-form',
}

const TITLE_KEYS: Record<ChipControl, keyof PveOverlayStrings> = {
  'add-above': 'addBlockAbove',
  'add-below': 'addBlockBelow',
  copy: 'copySection',
  drag: 'dragToReorder',
  duplicate: 'duplicateBlock',
  edit: 'editBlock',
  'paste-below': 'pasteBelow',
  remove: 'removeBlock',
  'show-in-layout': 'showInLayout',
}

/**
 * The section tag: the section's number and name on its top-left corner, in the accent. In the
 * full-screen view the rail or the dock holds the section's actions, so the tag only names it
 * (its one button selects the section). In the edit view there is no rail or dock, so the tag
 * also carries the actions, each an icon and a word. Lives inside the overlay layer and
 * re-enables pointer events for itself.
 */
export class RowChip {
  private readonly callbacks: RowChipCallbacks
  private chip: HTMLDivElement | null = null
  private getUnit: () => number = () => 1
  private signature = ''
  private strings: PveOverlayStrings = DEFAULT_OVERLAY_STRINGS
  private target: Element | null = null

  constructor(callbacks: RowChipCallbacks) {
    this.callbacks = callbacks
  }

  get element(): HTMLElement | null {
    return this.chip
  }

  get targetElement(): Element | null {
    return this.target
  }

  hide(): void {
    this.target = null
    if (this.chip) {
      this.chip.style.display = 'none'
    }
  }

  mount(layer: HTMLElement, getUnit?: () => number): void {
    if (this.chip) {
      return
    }
    if (getUnit) {
      this.getUnit = getUnit
    }
    const chip = layer.ownerDocument.createElement('div')
    chip.className = 'tag'
    chip.setAttribute('data-pve-chip', '')
    // The chip is metadata UI, never page content — stop clicks from reaching the page
    chip.addEventListener('click', (event) => event.stopPropagation())
    layer.appendChild(chip)
    this.chip = chip
  }

  refresh(): void {
    if (!this.chip || !this.target) {
      return
    }
    if (!this.target.isConnected) {
      this.hide()
      return
    }
    placeTag(this.chip, this.target.getBoundingClientRect(), this.getUnit())
  }

  setStrings(strings: PveOverlayStrings): void {
    this.strings = strings
    // Force the next show() to rebuild the buttons with the new titles
    this.signature = ''
  }

  show(
    target: Element,
    ops: RowChipOptions,
    label: RowChipLabel = { actions: true, name: '', number: '' },
  ): void {
    if (!this.chip) {
      return
    }
    const signature = `${opsSignature(ops)}|${label.actions}|${label.number}|${label.name}`
    if (this.target !== target || this.signature !== signature) {
      this.target = target
      this.signature = signature
      this.render(ops, label)
    }
    this.chip.style.display = 'flex'
    this.refresh()
  }

  unmount(): void {
    this.chip?.remove()
    this.chip = null
    this.target = null
    this.signature = ''
  }

  private nameNodes(doc: Document, label: RowChipLabel): Node[] {
    const nodes: Node[] = []
    if (label.number) {
      const number = doc.createElement('b')
      number.className = 'num'
      number.textContent = label.number
      nodes.push(number)
    }
    const name = doc.createElement('span')
    name.className = 'name'
    name.textContent = label.name
    // A space between the number and the name: not drawn in the tag's flex row, but read out, so
    // the accessible name holds the visible words as spoken ("02 Selected projects")
    if (nodes.length) {
      nodes.push(doc.createTextNode(' '))
    }
    nodes.push(name)
    return nodes
  }

  private render(ops: RowChipOptions, label: RowChipLabel): void {
    const chip = this.chip!
    const doc = chip.ownerDocument
    chip.textContent = ''

    if (!label.actions) {
      const select = doc.createElement('button')
      select.type = 'button'
      select.setAttribute('data-pve-chip-action', 'select')
      // The name starts with what the tag shows, so speech input can say what it sees (WCAG 2.5.3).
      // A tag with neither a number nor a name is still named
      const words = [label.number, label.name].filter(Boolean).join(' ')
      select.setAttribute(
        'aria-label',
        words
          ? this.strings.selectSectionNamed.replace('{{name}}', words)
          : this.strings.selectSection,
      )
      select.append(...this.nameNodes(doc, label))
      select.addEventListener('click', () => this.callbacks.onSelect?.())
      chip.appendChild(select)
      // The grip: a section drags on the page in the full-screen view too. A press
      // on it that never moves is a click on the tag, and selects the section as the rest does
      if (ops.move) {
        const grip = this.control(doc, 'drag')
        grip.addEventListener('click', () => this.callbacks.onSelect?.())
        chip.appendChild(grip)
      }
      return
    }

    if (label.name) {
      const name = doc.createElement('span')
      name.className = 'label'
      name.append(...this.nameNodes(doc, label))
      chip.appendChild(name)
      const rule = doc.createElement('span')
      rule.className = 'vr'
      chip.appendChild(rule)
    }

    const actions: ChipControl[] = []
    if (ops.edit) {
      actions.push('edit')
    }
    if (ops.add) {
      actions.push('add-above', 'add-below')
    }
    if (ops.duplicate) {
      actions.push('duplicate')
    }
    if (ops.copy) {
      actions.push('copy')
    }
    if (ops.paste) {
      actions.push('paste-below')
    }
    if (ops.remove) {
      actions.push('remove')
    }
    if (ops.reveal) {
      actions.push('show-in-layout')
    }
    // Last in the DOM, first on screen (CSS order): the grip leads the tag
    if (ops.move) {
      actions.push('drag')
    }
    for (const action of actions) {
      chip.appendChild(this.control(doc, action))
    }
  }

  /** One of the tag's controls: the grip, or an action as an icon and a word (copy and paste: an icon). */
  private control(doc: Document, action: ChipControl): HTMLButtonElement {
    const button = doc.createElement('button')
    button.type = 'button'
    button.setAttribute('data-pve-chip-action', action)
    const title = this.strings[TITLE_KEYS[action]]
    button.setAttribute('aria-label', title)
    button.appendChild(iconElement(doc, ICON[action]))
    if (action === 'drag') {
      button.title = title
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault()
        this.callbacks.onDragStart(event)
      })
    } else {
      if (ICON_ONLY.has(action)) {
        button.title = title
      } else {
        const word = doc.createElement('span')
        word.textContent = title
        button.appendChild(word)
      }
      button.addEventListener('click', () => this.callbacks.onAction(action))
    }
    return button
  }
}

const opsSignature = (ops: RowChipOptions): string =>
  `${ops.add ? 'a' : ''}${ops.duplicate ? 'd' : ''}${ops.edit ? 'e' : ''}${ops.move ? 'm' : ''}` +
  `${ops.remove ? 'r' : ''}${ops.reveal ? 'l' : ''}${ops.copy ? 'c' : ''}${ops.paste ? 'p' : ''}`
