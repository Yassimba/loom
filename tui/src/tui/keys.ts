import { type Keybinding, setKeybindings } from '@earendil-works/pi-tui';
import { KeybindingsManager, keyDisplayText } from './theme.ts';

export type Binding = Keybinding;

// Pi's own actions and defaults, with one of Loom's: Pi leaves the session picker unbound.
const own = { 'app.session.resume': 'ctrl+r' } as const;

/** The one set of keys, for Loom and for Pi's editor, lists and pickers. */
export const manager = new KeybindingsManager(own);
setKeybindings(manager);

export const pressed = (data: string, binding: Binding) => manager.matches(data, binding);

/** A binding's keys as Pi prints them in its hints. */
export const keyName = keyDisplayText;

/**
 * Applies Pi's keybindings.json (in its agent folder, read and migrated as Pi does), or the defaults when there
 * is none. Answers the keys the file gives to two actions, which is the one mistake Pi can name.
 */
export function loadKeys(): string {
  manager.setUserBindings({ ...own, ...KeybindingsManager.create().getUserBindings() });
  return manager
    .getConflicts()
    .map((clash) => `${clash.key} is given to ${clash.keybindings.join(' and ')}`)
    .join(' · ');
}

// What Loom answers to outside Pi's pickers, which print their own keys. Pi's words, except where Loom differs.
const shown: [Binding, string?][] = [
  ['tui.input.submit', 'Send message'],
  ['tui.input.newLine'],
  ['tui.input.tab', 'Complete a command, skill or path'],
  ['app.message.followUp'],
  ['app.message.dequeue'],
  ['app.interrupt', 'Stop the agent'],
  ['app.clear', 'Clear editor (first) / exit (second)'],
  ['app.exit', 'Exit when editor is empty (the agent keeps working)'],
  ['app.suspend'],
  ['app.model.select'],
  ['app.model.cycleForward'],
  ['app.model.cycleBackward'],
  ['app.thinking.cycle'],
  ['app.tools.expand'],
  ['app.thinking.toggle'],
  ['app.editor.external'],
  ['app.clipboard.pasteImage'],
  ['app.message.copy'],
  ['app.session.resume'],
  ['app.session.new'],
  ['app.session.tree'],
];

/** `/hotkeys`: every action with its keys now and its name for keybindings.json, as a Markdown table. */
export function hotkeys(): string {
  const rows = shown.map(([binding, words]) => {
    const keys = manager.getKeys(binding).join(', ') || 'unbound';
    return `| \`${keys}\` | ${words ?? manager.getDefinition(binding).description} | \`${binding}\` |`;
  });
  return ['| Key | Action | Name in keybindings.json |', '|---|---|---|', ...rows].join('\n');
}
