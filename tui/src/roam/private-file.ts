import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const folder = () => join(homedir(), '.config', 'pir');

export const privatePath = (name: string) => join(folder(), name);

export function readPrivate(name: string): string | undefined {
  try {
    return readFileSync(privatePath(name), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

export const removePrivate = (name: string) => rmSync(privatePath(name), { force: true });

export function writePrivate(name: string, text: string) {
  mkdirSync(folder(), { recursive: true, mode: 0o700 });
  const temp = privatePath(name + randomUUID());
  writeFileSync(temp, text, { mode: 0o600, flag: 'wx' });
  renameSync(temp, privatePath(name));
}
