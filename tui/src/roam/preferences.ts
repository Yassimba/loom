import { privatePath, readPrivate, writePrivate } from './private-file.ts';

/** What a person chose for models in Loom, by Roam's keys for them. */
export type Preferences = {
  /** The models Ctrl+P cycles through, in order. */
  scope?: string[];
  /** The thinking level each model starts with. */
  thinking: Record<string, string>;
  /** The model of a new chat where Roam names none. */
  model?: string;
};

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
    (data.model !== undefined && typeof data.model !== 'string') ||
    (data.scope !== undefined &&
      !(Array.isArray(data.scope) && data.scope.every((key: unknown) => typeof key === 'string')))
  )
    throw Error(`Invalid model preferences in ${privatePath(FILE)}`);
  return data;
}

export const prefer = (change: Partial<Preferences>) =>
  writePrivate(FILE, JSON.stringify({ ...preferences(), ...change }));
