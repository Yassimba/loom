import type { Component, TUI } from '@earendil-works/pi-tui';

export type Panel = <T>(
  make: (tui: TUI, finish: (result?: T) => void) => Component,
) => Promise<T | undefined>;
