import { type Reference, resolvedPath } from '@earendil-works/pi-roam/v1';
import type { MachineId } from '@earendil-works/pi-roam/v1/environments';
import { Files } from '@earendil-works/pi-roam/v1/files';
import type { Client, Detail, Draft } from '../types.ts';
import { placeOf, read, valueOnce } from './things.ts';

export type FileSubject = { machine: MachineId; path: string };
export type Found = { path: string; kind: 'file' | 'directory' };

export async function onMachine<T>(
  c: Client,
  d: Detail | Draft,
  use: (files: Reference<typeof Files>, folder: string, machine: MachineId) => Promise<T>,
) {
  if (!d.location) throw Error('This session has no working folder.');
  const { machine, folder } = d.location;
  return read(c, Files, { workspace: placeOf(d), machine }, (ref) => use(ref, folder, machine));
}

export async function homeOf(c: Client, files: Reference<typeof Files>) {
  const home = await valueOnce(c, files.home);
  return home.kind === 'found' ? home.home : undefined;
}

export function fullPath(input: string, folder: string, home: string | undefined) {
  const path =
    home && /^~(?:[\\/]|$)/.test(input) ? resolvedPath(home, input.slice(2)) : resolvedPath(folder, input);
  return path ?? input;
}

export function fileAt(c: Client, d: Detail | Draft, input: string): Promise<FileSubject | undefined> {
  return onMachine(c, d, async (files, folder, machine) => {
    const home = input.startsWith('~') ? await homeOf(c, files) : undefined;
    const path = fullPath(input, folder, home);
    return { machine, path: (await files.info({ path }, c.ctx)).path };
  }).catch(() => undefined);
}

export function searchFiles(c: Client, d: Detail | Draft, query: string): Promise<Found[]> {
  return onMachine(c, d, async (files, folder) =>
    folder ? (await files.search({ folder, query: query.slice(0, 200) }, c.ctx)).files : [],
  );
}

export function uploadFile(
  c: Client,
  d: Detail | Draft,
  send: (url: string, body: Blob) => Promise<Response>,
  name: string,
  body: Blob,
) {
  return onMachine(c, d, async (files) => {
    const { url, path } = await files.attach({ name }, c.ctx);
    const response = await send(url, body);
    if (!response.ok) throw Error(`Cannot upload ${name} (HTTP ${response.status})`);
    return path;
  });
}
