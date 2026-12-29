import { appendedPath, ThingsList, Workspace, type WorkspaceId } from '@earendil-works/pi-roam/v1';
import { Project } from '@earendil-works/pi-roam/v1/coding';
import {
  FOLDERS_NAME,
  formatFolders,
  parseFolders,
  PROJECT_FOLDERS_NAME,
} from '../../../extensions/pi-add-dir/src/session-folders.ts';
import { InstructionsKind } from '@earendil-works/pi-roam/v1/prompt';
import type { Client, Detail, Draft } from '../types.ts';
import { fullPath, homeOf, onMachine } from './files.ts';
import { isDraft, places, read, valueOnce } from './things.ts';

async function instructions(c: Client, workspace: WorkspaceId, name = FOLDERS_NAME) {
  return read(c, ThingsList, { workspace, kind: InstructionsKind.name, from: 'here' }, async (ref) =>
    (await valueOnce(c, ref.list)).rows.find((row) => row.name === name),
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
    const paths = parseFolders(await valueOnce(c, ref.text));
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
  await keep(c, d.session, FOLDERS_NAME, paths);
}

async function keep(c: Client, workspace: WorkspaceId, name: string, paths: string[]) {
  const text = formatFolders(paths);
  const row = await instructions(c, workspace, name);
  if (row)
    return read(c, InstructionsKind.contract, { workspace, thing: row.thing }, async (ref) => {
      if (!ref.set) throw Error('You cannot change these folders.');
      await ref.set({ text }, c.ctx);
    });
  await read(c, Workspace, { workspace }, async (ref) => {
    if (!ref.makeThing) throw Error('You cannot add folders here.');
    await ref.makeThing({ kind: InstructionsKind.name, name, input: { text } }, c.ctx);
  });
}

/** Who has some folders: this session alone, or every session of its project. */
export type FolderScope = {
  label: string;
  paths: string[];
  /** Replaces them. Missing when you may not. */
  save?: (paths: string[]) => Promise<void>;
};

/** The session's own folders, then its project's when it is in one. */
export async function folderScopes(c: Client, d: Detail | Draft): Promise<[FolderScope, FolderScope?]> {
  const own: FolderScope = {
    label: 'This session',
    paths: await sessionFolders(c, d),
    save: (paths) => saveFolders(c, d, paths),
  };
  const place = isDraft(d)
    ? d.place
    : await read(
        c,
        Workspace,
        { workspace: d.session },
        async (ref) => (await valueOnce(c, ref.info)).parent,
      );
  const project = (await places(c, Project.name)).find(({ workspace }) => workspace === place);
  if (!project) return [own];
  const { workspace } = project;
  const row = await instructions(c, workspace, PROJECT_FOLDERS_NAME);
  const { paths, editable } = row
    ? await read(c, InstructionsKind.contract, { workspace, thing: row.thing }, async (ref) => ({
        paths: ref.text && parseFolders(await valueOnce(c, ref.text)),
        editable: ref.set !== undefined,
      }))
    : await read(c, Workspace, { workspace }, async (ref) => ({
        paths: [],
        editable: ref.makeThing !== undefined,
      }));
  // Edited by hand or not for this person to read: leave it alone.
  if (!paths) return [own];
  const save = (next: string[]) => keep(c, workspace, PROJECT_FOLDERS_NAME, next);
  return [own, { label: `Every session in ${project.name}`, paths, ...(editable && { save }) }];
}

/**
 * The folders `input` may mean on the session's machine: the one at that path, else those whose name matches, best
 * first.
 */
export async function findFolders(c: Client, d: Detail | Draft, input: string) {
  return onMachine(c, d, async (ref, folder) => {
    const root = await homeOf(c, ref);
    const path = fullPath(input, folder, root);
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
