import { type Component, stripTerminalSequences, type TUI } from '@earendil-works/pi-tui';
import type { Panel } from '../src/tui/dialog.ts';

/** Stands in for the screen's panel slot: one of Pi's pickers at a time, pressed and read by the test. */
export function panel() {
  let shown: Component | undefined;
  const show: Panel = (make) =>
    new Promise((resolve) => {
      shown = make({ requestRender() {}, terminal: { rows: 30 } } as unknown as TUI, (result) => {
        shown = undefined;
        resolve(result);
      });
    });
  return {
    show,
    open: () => shown !== undefined,
    key: (...keys: string[]) => keys.forEach((data) => shown!.handleInput!(data)),
    read: (width = 100) => (shown ? shown.render(width).map(stripTerminalSequences).join('\n') : ''),
  };
}
/** Lets loaders and other promises the picker started run. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
