/**
 * The editor's icons, as data, so the page overlay (DOM) and the admin (React) draw the same
 * shapes. 24px grid, round 1.75px strokes in currentColor unless a shape says otherwise.
 */
export type IconShape = [tag: 'circle' | 'path' | 'rect', attrs: Record<string, string>]

export type IconName =
  | 'add'
  | 'add-above'
  | 'add-below'
  | 'arrow-right'
  | 'back'
  | 'close'
  | 'copy'
  | 'desktop'
  | 'down'
  | 'duplicate'
  | 'edit'
  | 'exit'
  | 'field-image'
  | 'field-link'
  | 'field-list'
  | 'field-text'
  | 'grip'
  | 'layout'
  | 'more'
  | 'move'
  | 'outline'
  | 'outline-on'
  | 'paste'
  | 'phone'
  | 'redo'
  | 'remove'
  | 'show-in-form'
  | 'standard-view'
  | 'tablet'
  | 'undo'
  | 'up'
  | 'versions'

export const ICONS: Record<IconName, IconShape[]> = {
  add: [['path', { d: 'M12 5v14M5 12h14', 'stroke-width': '2.2' }]],
  'add-above': [
    ['path', { d: 'M4 4h16' }],
    ['path', { d: 'M12 9v10M7 14h10' }],
  ],
  'add-below': [
    ['path', { d: 'M4 20h16' }],
    ['path', { d: 'M12 5v10M7 10h10' }],
  ],
  'arrow-right': [['path', { d: 'M5 12h14M13 6l6 6-6 6' }]],
  back: [['path', { d: 'M15 5l-7 7 7 7' }]],
  close: [['path', { d: 'M6 6l12 12M18 6 6 18' }]],
  // A clipboard with lines on it: the section is kept, not yet put anywhere
  copy: [
    ['rect', { height: '16', rx: '2', width: '14', x: '5', y: '5' }],
    ['path', { d: 'M9 5V3.5h6V5M9 11h6M9 15h4' }],
  ],
  desktop: [
    ['rect', { height: '12.5', rx: '1.5', width: '19', x: '2.5', y: '4' }],
    ['path', { d: 'M8.5 20h7M12 16.5V20' }],
  ],
  down: [['path', { d: 'M12 5v14M6 13l6 6 6-6' }]],
  duplicate: [
    ['rect', { height: '12', rx: '1.5', width: '12', x: '8', y: '8' }],
    [
      'path',
      { d: 'M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8' },
    ],
  ],
  edit: [['path', { d: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z' }]],
  exit: [['path', { d: 'M19 12H5M11 18l-6-6 6-6' }]],
  'field-image': [
    ['rect', { height: '16', rx: '1.5', width: '18', x: '3', y: '4' }],
    ['path', { d: 'M3.5 16.5 9 11l4 4 2.5-2.5L21 18' }],
    ['circle', { cx: '15.5', cy: '8.5', r: '1.5' }],
  ],
  'field-link': [
    ['path', { d: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1' }],
    ['path', { d: 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1' }],
  ],
  'field-list': [['path', { d: 'M9 6h11M9 12h11M9 18h11M4.5 6h.5M4.5 12h.5M4.5 18h.5' }]],
  'field-text': [['path', { d: 'M5 7V5h14v2M12 5v14M9 19h6' }]],
  grip: [9, 15].flatMap((cx): IconShape[] =>
    [6, 12, 18].map((cy): IconShape => ['circle', { cx: String(cx), cy: String(cy), r: '1.1' }]),
  ),
  layout: [
    ['rect', { height: '17', rx: '1', width: '17', x: '3.5', y: '3.5' }],
    ['path', { d: 'M3.5 9h17M3.5 15h17' }],
  ],
  more: [5, 12, 19].map((cx): IconShape => [
    'circle',
    { cx: String(cx), cy: '12', fill: 'currentColor', r: '1.4', stroke: 'none' },
  ]),
  move: [
    ['path', { d: 'M8 3.5v17M4.5 7 8 3.5 11.5 7' }],
    ['path', { d: 'M16 20.5v-17M12.5 17l3.5 3.5 3.5-3.5' }],
  ],
  outline: [
    ['rect', { height: '16', rx: '1.5', width: '18', x: '3', y: '4' }],
    ['path', { d: 'M9.5 4v16' }],
  ],
  'outline-on': [
    ['rect', { height: '16', rx: '1.5', width: '18', x: '3', y: '4' }],
    ['path', { d: 'M9.5 4v16' }],
    ['path', { d: 'M3.8 4.8h5v14.4h-5z', fill: 'currentColor', stroke: 'none' }],
  ],
  // The clipboard with an arrow out of it: the copy goes here
  paste: [
    ['rect', { height: '16', rx: '2', width: '14', x: '5', y: '5' }],
    ['path', { d: 'M9 5V3.5h6V5M12 9.5v7M9 13.5l3 3 3-3' }],
  ],
  phone: [
    ['rect', { height: '19', rx: '1.5', width: '10', x: '7', y: '2.5' }],
    ['path', { d: 'M11 18.5h2' }],
  ],
  redo: [['path', { d: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13' }]],
  remove: [
    ['path', { d: 'M4 7h16M10 11v6M14 11v6' }],
    ['path', { d: 'M6 7l1 12.5A1.5 1.5 0 0 0 8.5 21h7a1.5 1.5 0 0 0 1.5-1.5L18 7' }],
    ['path', { d: 'M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7' }],
  ],
  'show-in-form': [
    ['rect', { height: '16', rx: '1.5', width: '17', x: '3.5', y: '4' }],
    ['path', { d: 'M14 4v16M6.5 8h4M6.5 11.5h4M6.5 15h4' }],
  ],
  'standard-view': [
    ['rect', { height: '18', rx: '1.5', width: '15', x: '4.5', y: '3' }],
    ['path', { d: 'M8.5 8h7M8.5 12h7M8.5 16h4' }],
  ],
  tablet: [
    ['rect', { height: '19', rx: '1.5', width: '14', x: '5', y: '2.5' }],
    ['path', { d: 'M11 18.5h2' }],
  ],
  undo: [['path', { d: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11' }]],
  up: [['path', { d: 'M12 19V5M6 11l6-6 6 6' }]],
  versions: [
    ['path', { d: 'M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5' }],
    ['path', { d: 'M3.5 4v4.5H8M12 7.5V12l3 2' }],
  ],
}

/** Which icon a field's tag shows, from the field's type (or the kit's link marker). */
export const fieldIcon = (type: string | undefined): IconName => {
  switch (type) {
    case 'array':
    case 'blocks':
      return 'field-list'
    case 'link':
      return 'field-link'
    case 'upload':
      return 'field-image'
    default:
      return 'field-text'
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg'

/** An icon as DOM, built with createElementNS (no innerHTML, so Trusted Types sites don't throw). */
export const iconElement = (doc: Document, name: IconName, size = 13): SVGSVGElement => {
  const svg = doc.createElementNS(SVG_NS, 'svg')
  for (const [attr, value] of Object.entries({
    'aria-hidden': 'true',
    fill: 'none',
    height: String(size),
    stroke: 'currentColor',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'stroke-width': '1.75',
    viewBox: '0 0 24 24',
    width: String(size),
  })) {
    svg.setAttribute(attr, value)
  }
  for (const [tag, attrs] of ICONS[name]) {
    const shape = doc.createElementNS(SVG_NS, tag)
    for (const [attr, value] of Object.entries(attrs)) {
      shape.setAttribute(attr, value)
    }
    svg.appendChild(shape)
  }
  return svg
}
