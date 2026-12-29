import {
  CombinedAutocompleteProvider,
  replaceControlCharacters,
  fuzzyFilter,
  type AutocompleteItem,
  type AutocompleteProvider,
  type SlashCommand,
} from '@earendil-works/pi-tui';
import { completeDirectories } from '../../../extensions/pi-add-dir/src/paths.ts';
import type { Found } from '../roam/files.ts';
import type { Skill, Template } from '../roam/skills.ts';
import type { ModelEntry } from '../types.ts';
import { modelNames } from './panels/models.ts';
import { getToolPath } from './pi.ts';

/** A command as `/` offers it. */
export type Listed = {
  name: string;
  /** One without it is not offered. */
  description?: string;
  /** What may follow the name, as Pi shows it. A command without it takes nothing. */
  argument?: string;
  /** What Tab completes after the name. */
  completes?: 'folder' | 'model' | 'thinking' | SlashCommand['getArgumentCompletions'];
};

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
  /** The working folder, when it is on this computer. */
  directory?: string;
  /** Finds files where it is not, or where Pi's own search needs an `fd` that is not installed. */
  find?: (query: string) => Promise<Found[]>;
  models?: () => Promise<ModelEntry[]>;
  /** The thinking levels the session's model has. */
  levels?: () => readonly string[];
};
export function completion(
  commands: readonly Listed[],
  {
    skills = [],
    templates = [],
    directory,
    find = async () => [],
    models = async () => [],
    levels = () => [],
  }: Sources = {},
): AutocompleteProvider {
  const fd = directory ? getToolPath('fd') : null;
  const own = new Set(commands.map(({ name }) => name));
  const completing = new Set(commands.flatMap(({ name, completes }) => (completes ? [name] : [])));
  const matching = (items: AutocompleteItem[], prefix: string) =>
    fuzzyFilter(items, prefix, (item) => `${item.value} ${item.description ?? ''}`);
  const completers: Partial<Record<string, SlashCommand['getArgumentCompletions']>> = {
    ...(directory && { folder: (prefix) => foldersIn(prefix, directory) }),
    model: async (prefix) => matching(modelNames(await models()), prefix),
    thinking: (prefix) =>
      matching(
        levels().map((level) => ({ value: level, label: level })),
        prefix,
      ),
  };
  const choices = skills.map(({ name, description }) => ({
    name,
    description: replaceControlCharacters(description),
  }));
  const provider = new CombinedAutocompleteProvider(
    [
      ...commands.flatMap(({ name, description, argument, completes }) =>
        description
          ? {
              name,
              description,
              ...(argument && { argumentHint: argument }),
              getArgumentCompletions: typeof completes === 'string' ? completers[completes] : completes,
            }
          : [],
      ),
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
    fd,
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
        const files = fd
          ? ((await provider.getSuggestions(lines, row, col, opts))?.items ?? [])
          : (await find(query)).map(({ path, kind }) => {
              const shown = replaceControlCharacters(path) + (kind === 'directory' ? '/' : '');
              return { value: mention(shown), label: shown };
            });
        const items = [...named, ...files];
        return items.length ? { prefix: at, items } : null;
      }
      // Tab asks for files, which a command’s name and these commands’ arguments are not.
      const slash = /^\s*\/[\w:-]*$/.test(before) || completing.has(before.match(/^\s*\/(\S+) /)?.[1] ?? '');
      if (!directory && !slash) return null;
      return provider.getSuggestions(lines, row, col, slash ? { ...opts, force: false } : opts);
    },
  };
}
