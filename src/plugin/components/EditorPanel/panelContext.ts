'use client'

import { createContext, useContext } from 'react'

/** What a list's row needs from the panel around it: a way one level down. */
export type PanelRows = { openRow: (path: string) => void }

/** Present inside the editor's panel only: a row there opens one level down instead of in place. */
export const PanelRowsContext = createContext<null | PanelRows>(null)

export const usePanelRows = (): null | PanelRows => useContext(PanelRowsContext)
