// The package has no @types/react-dom; the one function visual-editor-script.spec.tsx uses.
declare module 'react-dom/server' {
  import type { ReactNode } from 'react'
  export function renderToStaticMarkup(element: ReactNode): string
}
