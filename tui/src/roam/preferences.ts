import { privatePath, readPrivate, writePrivate } from './private-file.ts';

export type Preferences = {
  scope?: string[];
  thinking: Record<string, string>;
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
    throw Error(`Cannot read the model settings in ${privatePath(FILE)}. Delete this file to reset them.`);
  return data;
}

export const prefer = (change: Partial<Preferences>) =>
  writePrivate(FILE, JSON.stringify({ ...preferences(), ...change }));
