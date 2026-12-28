import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

type Preferences = { scope?: string[]; thinking: Record<string, string> };

function path() {
  return join(homedir(), '.config', 'pir', 'models.json');
}

export function preferences(): Preferences {
  let raw: string;
  try {
    raw = readFileSync(path(), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { thinking: {} };
    throw error;
  }
  const data = JSON.parse(raw);
  if (
    !data?.thinking ||
    typeof data.thinking !== 'object' ||
    Array.isArray(data.thinking) ||
    !Object.values(data.thinking).every((level) => typeof level === 'string') ||
    (data.scope !== undefined &&
      !(Array.isArray(data.scope) && data.scope.every((key: unknown) => typeof key === 'string')))
  )
    throw Error(`Invalid model preferences in ${path()}`);
  return data;
}

export function savePreferences(data: Preferences) {
  const file = path();
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
  renameSync(temp, file);
}

/** Keeps the models Ctrl+P cycles through, in order, for later runs. */
export function saveScope(keys: string[]) {
  savePreferences({ ...preferences(), scope: [...new Set(keys)] });
}
