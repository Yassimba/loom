import { until, type Context, type Reference } from '@earendil-works/pi-roam/v1';
import type { MachineId } from '@earendil-works/pi-roam/v1/environments';
import { Files } from '../../node_modules/@earendil-works/pi-roam/dist/plugins/files/contract.js';
import type { Client, Detail, Draft } from '../types.ts';
import { inProject, placeOf, read } from './sessions.ts';

/** What a file mention names. Its `path` is the machine's own spelling. */
export type FileSubject = { machine: MachineId; path: string };
export type Found = { path: string; kind: 'file' | 'directory' };

/** Uses the files of the machine the session works on. */
export async function onMachine<T>(
  c: Client,
  d: Detail | Draft,
  use: (files: Reference<typeof Files>, folder: string, machine: MachineId) => Promise<T>,
) {
  inProject(d);
  if (!d.location) throw Error('This session has no working folder.');
  const { machine, folder } = d.location;
  return read(c, Files, { workspace: placeOf(d), machine }, (ref) => use(ref, folder, machine));
}

export async function homeOf(files: Reference<typeof Files>, ctx: Context) {
  const home = await until(files.home, () => true, ctx);
  return home.kind === 'found' ? home.home : undefined;
}

/** `input` as a full path: from the machine's home for `~`, else from the working folder. */
export function fullPath(input: string, folder: string, home: string | undefined) {
  if (/^(?:\/|[A-Za-z]:[\\/])/.test(input)) return input;
  if (home && /^~(?:\/|$)/.test(input)) return home + input.slice(1);
  return `${folder}/${input}`;
}

/** The file or folder at `input`, or nothing when there is none. */
export function fileAt(c: Client, d: Detail | Draft, input: string): Promise<FileSubject | undefined> {
  return onMachine(c, d, async (files, folder, machine) => {
    const home = input.startsWith('~') ? await homeOf(files, c.ctx) : undefined;
    const path = fullPath(input, folder, home).replace(/(.)[\\/]+$/, '$1');
    return { machine, path: (await files.info({ path }, c.ctx)).path };
  }).catch(() => undefined);
}

/** The files and folders below the working folder that match `query` best. */
export function searchFiles(c: Client, d: Detail | Draft, query: string): Promise<Found[]> {
  return onMachine(
    c,
    d,
    async (files, folder) => (await files.search({ folder, query: query.slice(0, 200) }, c.ctx)).files,
  );
}

/** Puts a file in Roam's uploads folder on the session's machine. Answers its path there. */
export function uploadFile(c: Client, d: Detail | Draft, origin: string, name: string, body: Blob) {
  return onMachine(c, d, async (files) => {
    const { url, path } = await files.attach({ name }, c.ctx);
    const response = await fetch(new URL(url, origin), { method: 'PUT', body, redirect: 'error' });
    if (!response.ok) throw Error(`Upload of ${name} refused (${response.status})`);
    return path;
  });
}
