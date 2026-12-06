'use client'

import type { ErrorInfo, ReactNode } from 'react'

import { Component } from 'react'

export type EditorErrorBoundaryProps = {
  children?: ReactNode
  /** Shown instead of the children after an error. Nothing by default. */
  fallback?: ReactNode
  /** Runs once, after the error is caught: e.g. reopen the form the editor had hidden. */
  onError?: () => void
}

type State = { failed: boolean }

/**
 * Keeps an editor crash inside the editor. Payload's own edit form sits outside the boundary,
 * so it keeps working and saving. A failed boundary stays failed until it remounts, so it logs
 * once and never retries in a loop.
 */
export class EditorErrorBoundary extends Component<EditorErrorBoundaryProps, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(
      "[@strangetech/visual-editor] The visual editor stopped after an error. Payload's edit form still works.",
      error,
      info.componentStack,
    )
    this.props.onError?.()
  }

  render(): ReactNode {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children
  }
}
