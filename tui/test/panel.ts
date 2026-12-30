import { type Component, setKeybindings, stripTerminalSequences, type TUI } from '@earendil-works/pi-tui';
import { initTheme, KeybindingsManager } from '../src/pi.ts';
import type { Panel } from '../src/panels/panel.ts';

initTheme('dark');
setKeybindings(new KeybindingsManager());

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
export const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** What a terminal sends for the keys the tests press. */
export const press = {
  enter: '\r',
  escape: '\x1b',
  tab: '\t',
  up: '\x1b[A',
  down: '\x1b[B',
  ctrlC: '\x03',
  ctrlD: '\x04',
  ctrlJ: '\n',
  ctrlK: '\x0b',
  ctrlL: '\x0c',
  ctrlN: '\x0e',
  ctrlP: '\x10',
  ctrlR: '\x12',
  ctrlU: '\x15',
  ctrlY: '\x19',
  shiftTab: '\x1b[Z',
  altN: '\x1bn',
  altT: '\x1bt',
} as const;
