import {
  CombinedAutocompleteProvider,
  replaceControlCharacters,
  fuzzyFilter,
  type AutocompleteItem,
  type AutocompleteProvider,
  type SlashCommand,
} from '@earendil-works/pi-tui';
import { THINKING_LEVELS } from '@earendil-works/pi-roam/v1/harness';
import { completeDirectories } from '../../../extensions/pi-add-dir/src/paths.ts';
import type { Found } from '../roam/files.ts';
import type { Skill, Template } from '../roam/skills.ts';
import type { ModelEntry } from '../types.ts';
import { modelNames } from './models.ts';
const commands = [
  ['new', 'Start a fresh session in this project'],
  ['resume', 'Pick another session'],
  ['tree', 'Browse this conversation'],
  ['model', 'Choose the model', '[provider/model]'],
  ['thinking', 'Choose the thinking level', '[level]'],
  ['scoped-models', 'Choose the models Ctrl+P cycles through'],
  ['name', 'Rename this session'],
  ['archive', 'Archive this session and start a fresh one'],
  ['restore', 'Bring back an archived session'],
  ['add-dir', 'Include another folder in this session'],
  ['dirs', 'List the folders added to this session'],
  ['rm-dir', 'Forget an added folder without deleting files'],
  ['compact', 'Summarise earlier context', '[what to keep]'],
  ['copy', 'Copy the last reply'],
  ['session', 'Show what this session is and has used'],
  ['export', 'Save this conversation as HTML, or .jsonl', '[path]'],
  ['settings', 'Change your Pi settings and auto-compact'],
  ['earlier', 'Load older messages'],
  ['hotkeys', 'List every shortcut'],
  ['reload', 'Read keybindings.json again'],
  ['status', 'Show the session and connection'],
  ['refresh', 'Reattach to this session'],
  ['help', 'List commands'],
  ['quit', 'Leave without stopping the agent'],
].map(([name, description, argumentHint]) => ({ name, description, ...(argumentHint && { argumentHint }) }));

const own = new Set(commands.map(({ name }) => name));
/** The folders `prefix` may go on to, led by the one it already names in full, so that Enter keeps that one. */
function foldersIn(prefix: string, directory: string) {
  const inside = completeDirectories(prefix, directory);
  return inside && /[\\/]$/.test(prefix) ? [{ value: prefix, label: './' }, ...inside] : inside;
}
/** `@` before a path, as `parts` in roam/skills.ts reads it. */
export const mention = (path: string) => (/\s/.test(path) ? `@"${path}"` : '@' + path);
/** What the editor can complete to, where the session is. */
export type Sources = {
  skills?: Skill[];
  templates?: Template[];
  /** The working folder, when it is on this Mac. */
  directory?: string;
  /** Finds files where it is not. */
  find?: (query: string) => Promise<Found[]>;
  models?: () => Promise<ModelEntry[]>;
};
export function completion({
  skills = [],
  templates = [],
  directory,
  find = async () => [],
  models = async () => [],
}: Sources): AutocompleteProvider {
  const matching = (items: AutocompleteItem[], prefix: string) =>
    fuzzyFilter(items, prefix, (item) => `${item.value} ${item.description ?? ''}`);
  const levels = THINKING_LEVELS.map((level) => ({ value: level, label: level }));
  const completers: Record<string, SlashCommand['getArgumentCompletions']> = {
    ...(directory && { 'add-dir': (prefix) => foldersIn(prefix, directory) }),
    model: async (prefix) => matching(modelNames(await models()), prefix),
    thinking: (prefix) => matching(levels, prefix),
  };
  const choices = skills.map(({ name, description }) => ({
    name,
    description: replaceControlCharacters(description),
  }));
  const provider = new CombinedAutocompleteProvider(
    [
      ...commands.map((command) => ({ ...command, getArgumentCompletions: completers[command.name] })),
      // As in Pi, a command wins over a template of its name.
      ...templates
        .filter(({ name }) => !own.has(name))
        .map((t) => ({
          ...t,
          description: replaceControlCharacters(t.description),
          ...(t.argumentHint && { argumentHint: replaceControlCharacters(t.argumentHint) }),
        })),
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
      const at = before.match(/(?:^|\s)(@(?:"[^"]*|[^\s"]*))$/)?.[1];
      if (at) {
        const query = at.slice(1).replace(/^"/, '').toLowerCase();
        const named = choices
          .filter((s) => s.name.toLowerCase().includes(query))
          .map((s) => ({ value: '@' + s.name, label: '@' + s.name, description: s.description }));
        const files = directory
          ? ((await provider.getSuggestions(lines, row, col, opts))?.items ?? [])
          : (await find(query)).map(({ path, kind }) => {
              const shown = replaceControlCharacters(path) + (kind === 'directory' ? '/' : '');
              return { value: mention(shown), label: shown };
            });
        const items = [...named, ...files];
        return items.length ? { prefix: at, items } : null;
      }
      // Tab asks for files, which a command’s name and these commands’ arguments are not.
      const slash = /^\s*\/(?:[\w:-]*$|(?:add-dir|model|thinking) )/.test(before);
      if (!directory && !slash) return null;
      return provider.getSuggestions(lines, row, col, slash ? { ...opts, force: false } : opts);
    },
  };
}
