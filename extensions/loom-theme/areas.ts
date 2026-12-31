// Lets the title bar reach a session's area, whose tabs only its own children can read. Those children link it here:
// `merge.tsx` on a desktop, `area.tsx` on a phone. The launcher adds an opener for areas that nothing has linked yet.

import type { PaneEdit, PaneNode } from "@earendil-works/pi-roam/v1/web/layout";

/** How long (ms) a hide waits for the chat to get the focus. */
export const WANT_MS = 2000;

/** A desktop area's pane tree, and the way to edit it. */
export type Grid = { readonly tree: PaneNode; readonly arrange: (edits: readonly PaneEdit[]) => void };

/**
 * `visible`: the panes shown now. `beside`: the views outside the chat's group. `hidden`: the chat's group is zoomed, which hides
 * those views. A phone shows one view, so it has no `beside` and no `grid`.
 */
export type Stands = {
  readonly visible: readonly string[];
  readonly beside: readonly string[];
  readonly hidden: boolean;
  readonly grid: Grid | undefined;
};

/** `key` is the area's own object, which stays the same as long as the area exists. */
export type Link<T> = {
  readonly key: object;
  readonly tabs: T;
} & Stands;

/** The area and the opener added last. */
export type AreasNow<T> = { readonly link: Link<T> | undefined; readonly opener: (() => void) | undefined };

export class Areas<T> {
  readonly #links: Link<T>[] = [];
  readonly #openers: (() => void)[] = [];
  readonly #wanted = new WeakMap<object, number>();
  readonly #listeners = new Set<() => void>();
  #now: AreasNow<T> = { link: undefined, opener: undefined };

  readonly subscribe = (changed: () => void): (() => void) => {
    this.#listeners.add(changed);
    return () => this.#listeners.delete(changed);
  };

  readonly now = (): AreasNow<T> => this.#now;

  /** Adds an area. Call the result to remove it. */
  link(key: object, tabs: T, at: Stands): () => void {
    const link = { key, tabs, ...at };
    this.#links.push(link);
    this.#changed();
    return () => {
      const index = this.#links.indexOf(link);
      if (index === -1) return;
      this.#links.splice(index, 1);
      this.#changed();
    };
  }

  /** Adds a function that opens the launcher. Call the result to remove it. */
  opener(open: () => void): () => void {
    this.#openers.push(open);
    this.#changed();
    return () => {
      const index = this.#openers.indexOf(open);
      if (index === -1) return;
      this.#openers.splice(index, 1);
      this.#changed();
    };
  }

  /** Asks at time `now` to hide the area's views once its chat has the focus. `null` cancels. */
  want(key: object, now: number | null): void {
    if (now === null) this.#wanted.delete(key);
    else this.#wanted.set(key, now);
  }

  /** Whether a hide is still wanted at time `now`. Also clears it. */
  take(key: object, now: number): boolean {
    const asked = this.#wanted.get(key);
    if (asked === undefined) return false;
    this.#wanted.delete(key);
    return now - asked >= 0 && now - asked <= WANT_MS;
  }

  #changed(): void {
    this.#now = { link: this.#links.at(-1), opener: this.#openers.at(-1) };
    for (const changed of [...this.#listeners]) changed();
  }
}
