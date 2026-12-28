import {
  CombinedAutocompleteProvider,
  fuzzyFilter,
  replaceControlCharacters,
  type AutocompleteProvider,
} from '@earendil-works/pi-tui';
import { completeDirectories } from '../../../extensions/pi-add-dir/src/paths.ts';
import type { Skill } from '../roam/skills.ts';
const commands = [
  ['new', 'Start a fresh session in this project'],
  ['resume', 'Pick another session'],
  ['tree', 'Browse this conversation'],
  ['model', 'Choose the model'],
  ['thinking', 'Choose the thinking level'],
  ['scoped-models', 'Choose the models Ctrl+P cycles through'],
  ['name', 'Rename this session'],
  ['add-dir', 'Include another folder in this session'],
  ['dirs', 'List the folders added to this session'],
  ['rm-dir', 'Forget an added folder without deleting files'],
  ['compact', 'Summarise earlier context'],
  ['earlier', 'Load older messages'],
  ['hotkeys', 'List every shortcut'],
  ['reload', 'Read keybindings.json again'],
  ['status', 'Show the session and connection'],
  ['refresh', 'Reattach to this session'],
  ['help', 'List commands'],
  ['quit', 'Leave without stopping the agent'],
].map(([name, description]) => ({ name, description }));
/** The folders `prefix` may go on to, led by the one it already names in full, so that Enter keeps that one. */
function foldersIn(prefix: string, directory: string) {
  const inside = completeDirectories(prefix, directory);
  return inside && /[\\/]$/.test(prefix) ? [{ value: prefix, label: './' }, ...inside] : inside;
}
export function completion(skills: Skill[], directory?: string): AutocompleteProvider {
  const choices = skills.map(({ name, description }) => ({
    name,
    description: replaceControlCharacters(description),
  }));
  const provider = new CombinedAutocompleteProvider(
    [
      ...commands.map((command) =>
        command.name === 'add-dir' && directory
          ? {
              ...command,
              getArgumentCompletions: (prefix: string) => foldersIn(prefix, directory),
            }
          : command,
      ),
      ...choices.map((s) => ({ ...s, name: 'skill:' + s.name })),
    ],
    directory ?? '',
    directory ? 'fd' : null,
  );
  return {
    applyCompletion: provider.applyCompletion.bind(provider),
    shouldTriggerFileCompletion: (...args) => !!directory && provider.shouldTriggerFileCompletion(...args),
    async getSuggestions(lines, row, col, opts) {
      const before = lines[row].slice(0, col);
      const prefix = before.match(/(?:^|\s)(@[\w.-]*)$/)?.[1];
      if (prefix) {
        const items = fuzzyFilter(choices, prefix.slice(1), (s) => s.name).map((s) => ({
          value: '@' + s.name,
          label: '@' + s.name,
          description: s.description,
        }));
        if (items.length) return { prefix, items };
      }
      // Tab asks for files, which a command’s name and `/add-dir` are not.
      const slash = /^\s*\/(?:[\w:-]*$|add-dir )/.test(before);
      if (!directory && !slash) return null;
      return provider.getSuggestions(lines, row, col, slash ? { ...opts, force: false } : opts);
    },
  };
}
