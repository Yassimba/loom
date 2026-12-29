import type { Keybinding } from '@earendil-works/pi-tui';
import { KeybindingsManager, keys } from './pi.ts';

// Pi's own actions and defaults, with one of Loom's: Pi leaves the session picker unbound.
const own = { 'app.session.resume': 'ctrl+r' } as const;
keys.setUserBindings(own);
export { keys };

/**
 * Applies Pi's keybindings.json (in its agent folder, read and migrated as Pi does), or the defaults when there
 * is none. Answers the keys the file gives to two actions, which is the one mistake Pi can name.
 */
export function loadKeys(): string {
  keys.setUserBindings({ ...own, ...KeybindingsManager.create().getUserBindings() });
  return keys
    .getConflicts()
    .map((clash) => `${clash.key} is given to ${clash.keybindings.join(' and ')}`)
    .join(' · ');
}

const shown: [binding: Keybinding, loomsWordsForIt?: string][] = [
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
export function hotkeys(added: readonly { key: string; description: string }[] = []): string {
  const rows = shown.map(([binding, words]) => {
    const bound = keys.getKeys(binding).join(', ') || 'unbound';
    return `| \`${bound}\` | ${words ?? keys.getDefinition(binding).description} | \`${binding}\` |`;
  });
  for (const { key, description } of added) rows.push(`| \`${key}\` | ${description} | |`);
  return ['| Key | Action | Name in keybindings.json |', '|---|---|---|', ...rows].join('\n');
}
