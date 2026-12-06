// shortcut: the package has no @types/react-dom (adding it changes the root lockfile, outside this
// builder's scope); the boundary spec needs only these two members. Replace with the real types
// when the package next takes a dependency change.
declare module 'react-dom/client' {
  import type { ReactNode } from 'react'

  export type Root = { render: (children: ReactNode) => void; unmount: () => void }
  export const createRoot: (container: Element) => Root
}
