import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const folder = () => join(homedir(), '.config', 'pir');

/** The path of Loom's own file `name`. */
export const privatePath = (name: string) => join(folder(), name);

/** What Loom's own file `name` holds, or nothing when there is none. */
export function readPrivate(name: string): string | undefined {
  try {
    return readFileSync(privatePath(name), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Removes Loom's own file `name`. */
export const removePrivate = (name: string) => rmSync(privatePath(name), { force: true });

/** Replaces Loom's own file `name` in one step, readable by this user only. */
export function writePrivate(name: string, text: string) {
  mkdirSync(folder(), { recursive: true, mode: 0o700 });
  const temp = privatePath(name + randomUUID());
  writeFileSync(temp, text, { mode: 0o600, flag: 'wx' });
  renameSync(temp, privatePath(name));
}
