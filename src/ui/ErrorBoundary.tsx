import { Component, type ReactNode } from 'react'

/**
 * Catches a crash in one part of the page (e.g. the 3D view failing to load,
 * or WebGL being unavailable) and shows a message instead of a blank app.
 */
export class ErrorBoundary extends Component<{ fallback: (retry: () => void) => ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed ? this.props.fallback(() => this.setState({ failed: false })) : this.props.children
  }
}
