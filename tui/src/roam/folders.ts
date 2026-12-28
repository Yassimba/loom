import { appendedPath, ThingsList, until, Workspace } from '@earendil-works/pi-roam/v1';
import {
  FOLDERS_NAME,
  formatFolders,
  parseFolders,
} from '../../../extensions/pi-add-dir/src/session-folders.ts';
import { Files } from '../../node_modules/@earendil-works/pi-roam/dist/plugins/files/contract.js';
import { InstructionsKind } from '../../node_modules/@earendil-works/pi-roam/dist/plugins/prompt/contract.js';
import type { Client, Detail, Draft } from '../types.ts';
import { isDraft, placeOf, read } from './sessions.ts';

async function instructions(c: Client, workspace: Detail['session']) {
  return read(c, ThingsList, { workspace, kind: InstructionsKind.name, from: 'here' }, async (ref) =>
    (await until(ref.list, () => true, c.ctx)).rows.find((row) => row.name === FOLDERS_NAME),
  );
}

/** The session's extra folders. */
export async function sessionFolders(c: Client, d: Detail | Draft): Promise<string[]> {
  if (isDraft(d)) return d.folders;
  const workspace = d.session;
  const row = await instructions(c, workspace);
  if (!row) return [];
  return read(c, InstructionsKind.contract, { workspace, thing: row.thing }, async (ref) => {
    if (!ref.text) throw Error('You cannot read this session’s folders.');
    const paths = parseFolders(await until(ref.text, () => true, c.ctx));
    if (!paths) throw Error(`“${FOLDERS_NAME}” was edited by hand. Fix or remove it in Roam.`);
    return paths;
  });
}

/** Replaces the session's extra folders. */
export async function saveFolders(c: Client, d: Detail | Draft, paths: string[]) {
  if (isDraft(d)) {
    d.folders = paths;
    return;
  }
  const workspace = d.session;
  const text = formatFolders(paths);
  const row = await instructions(c, workspace);
  if (row)
    return read(c, InstructionsKind.contract, { workspace, thing: row.thing }, async (ref) => {
      if (!ref.set) throw Error('You cannot change this session’s folders.');
      await ref.set({ text }, c.ctx);
    });
  await read(c, Workspace, { workspace }, async (ref) => {
    if (!ref.makeThing) throw Error('You cannot add folders to this session.');
    await ref.makeThing({ kind: InstructionsKind.name, name: FOLDERS_NAME, input: { text } }, c.ctx);
  });
}

/**
 * The folders `input` may mean on the session's machine: the one at that path, else those whose name matches, best
 * first.
 */
export async function findFolders(c: Client, d: Detail | Draft, input: string) {
  // Roam reaches no machine from Global.
  if (isDraft(d) && d.project === undefined)
    throw Error('This folder is no Roam project yet. Send a first message, then add folders.');
  if (!d.location) throw Error('This session has no working folder.');
  const { machine, folder } = d.location;
  return read(c, Files, { workspace: placeOf(d), machine }, async (ref) => {
    const home = await until(ref.home, () => true, c.ctx);
    const root = home.kind === 'found' ? home.home : undefined;
    const full = /^(?:\/|[A-Za-z]:[\\/])/.test(input);
    const path = full
      ? input
      : /^~(?:\/|$)/.test(input) && root
        ? root + input.slice(1)
        : `${folder}/${input}`;
    try {
      return { path: await ref.folder({ path }, c.ctx) };
    } catch (error) {
      if (!root || /^[./~]|[\\/]/.test(input)) throw error;
    }
    // The same places Roam's page looks in.
    const found = await Promise.allSettled(
      [appendedPath(root, 'Projects') ?? root, root].map(async (under) => {
        const { files } = await ref.search({ folder: under, query: input, only: 'folders' }, c.ctx);
        return files.flatMap((file) => appendedPath(under, file.path) ?? []);
      }),
    );
    const matches = found.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    return { matches: [...new Set(matches)].slice(0, 20) };
  });
}

/** Where `path` really is on the session's machine. */
export async function placeFolder(c: Client, d: Detail | Draft, path: string) {
  const found = await findFolders(c, d, path);
  if (!found.path) throw Error(`Folder not found: ${path}`);
  return found.path;
}
