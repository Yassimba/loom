import type { Component, TUI } from '@earendil-works/pi-tui';

/** Shows a component of Pi's in place of the editor until it finishes. */
export type Panel = <T>(
  make: (tui: TUI, finish: (result?: T) => void) => Component,
) => Promise<T | undefined>;
