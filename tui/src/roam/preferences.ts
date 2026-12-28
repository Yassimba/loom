import { privatePath, readPrivate, writePrivate } from './private-file.ts';

type Preferences = { scope?: string[]; thinking: Record<string, string> };

const FILE = 'models.json';

export function preferences(): Preferences {
  const raw = readPrivate(FILE);
  if (raw === undefined) return { thinking: {} };
  const data = JSON.parse(raw);
  if (
    !data?.thinking ||
    typeof data.thinking !== 'object' ||
    Array.isArray(data.thinking) ||
    !Object.values(data.thinking).every((level) => typeof level === 'string') ||
    (data.scope !== undefined &&
      !(Array.isArray(data.scope) && data.scope.every((key: unknown) => typeof key === 'string')))
  )
    throw Error(`Invalid model preferences in ${privatePath(FILE)}`);
  return data;
}

const save = (data: Preferences) => writePrivate(FILE, JSON.stringify(data));

/** Keeps the models Ctrl+P cycles through, in order, for later runs. */
export const saveScope = (scope: string[]) => save({ ...preferences(), scope });

/** Keeps the thinking level a model starts with when it is chosen. */
export function rememberThinking(model: string, level: string) {
  const data = preferences();
  save({ ...data, thinking: { ...data.thinking, [model]: level } });
}
