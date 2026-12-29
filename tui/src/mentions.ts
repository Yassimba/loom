import { type AutocompleteProvider, replaceControlCharacters } from '@earendil-works/pi-tui';
import type { Found } from './roam/files.ts';
import type { Skill } from './roam/skills.ts';

/** `@` before a path, as `parts` in roam/skills.ts reads it. */
export const mention = (path: string) => (/\s/.test(path) ? `@"${path}"` : '@' + path);

/**
 * Adds to Pi's completion what `@` also names in Roam: skills, and the files of a session that works elsewhere, which
 * `find` looks up there.
 */
export function mentions(
  pi: AutocompleteProvider,
  skills: () => readonly Skill[],
  find?: (query: string) => Promise<Found[]>,
): AutocompleteProvider {
  return {
    applyCompletion: pi.applyCompletion.bind(pi),
    shouldTriggerFileCompletion: (...at) => !find && (pi.shouldTriggerFileCompletion?.(...at) ?? true),
    async getSuggestions(lines, row, col, options) {
      const before = lines[row].slice(0, col);
      const at = before.match(/(?:^|\s)(@(?:"[^"]*|[^\s"]*))$/)?.[1];
      // Elsewhere a path is no path of this computer, but commands complete all the same.
      if (!at) return find && !/^\s*\//.test(before) ? null : pi.getSuggestions(lines, row, col, options);
      const query = at.slice(1).replace(/^"/, '').toLowerCase();
      const named = skills()
        .filter(({ name }) => name.toLowerCase().includes(query))
        .map(({ name, description }) => ({
          value: '@' + name,
          label: '@' + name,
          description: replaceControlCharacters(description),
        }));
      const files = find
        ? (await find(query).catch(() => [])).map(({ path, kind }) => {
            const shown = replaceControlCharacters(path) + (kind === 'directory' ? '/' : '');
            return { value: mention(shown), label: shown };
          })
        : // Pi takes the `@` away from a file that is picked. Roam reads it.
          ((await pi.getSuggestions(lines, row, col, options))?.items ?? []).map(
            ({ trigger: _trigger, ...item }) => item,
          );
      const items = [...named, ...files];
      return items.length ? { prefix: at, items } : null;
    },
  };
}
