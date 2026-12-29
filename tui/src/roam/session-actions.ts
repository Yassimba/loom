import { randomUUID } from 'node:crypto';
import {
  ArchivedList,
  PI_WORKSPACE,
  type SessionId,
  sessionOf,
  until,
  Workspace,
  type WorkspaceId,
} from '@earendil-works/pi-roam/v1';
import { SessionWorkspace } from '@earendil-works/pi-roam/v1/sessions';
import type { Client, Session } from '../types.ts';
import { sessionName } from './sessions.ts';
import { globalPlace, read, valueOnce } from './things.ts';

export async function renameSession(c: Client, workspace: SessionId, name: string) {
  await read(c, Workspace, { workspace }, async (ref) => {
    if (!ref.setName) throw Error('You cannot rename this session.');
    await ref.setName({ name }, c.ctx);
  });
}

async function setArchived(c: Client, workspace: SessionId, parent: WorkspaceId, archived: boolean) {
  await read(c, Workspace, { workspace: parent }, async (ref) => {
    if (!ref.archiveWorkspace) throw Error(`You cannot ${archived ? 'archive' : 'restore'} this session.`);
    await ref.archiveWorkspace({ workspace, archived }, c.ctx);
  });
}

const infoOf = (c: Client, workspace: WorkspaceId) =>
  read(c, Workspace, { workspace }, (ref) => valueOnce(c, ref.info));

export async function archiveSession(c: Client, workspace: SessionId) {
  const { parent } = await infoOf(c, workspace);
  if (!parent) throw Error('Cannot find this session’s parent.');
  await setArchived(c, workspace, parent, true);
}

/** A session in Roam's Archive, and the place it goes back to. */
export type Archived = Session & { parent: WorkspaceId };

/** The archived sessions, the newest archived first. One in an archived project comes back only with that project. */
export async function listArchived(c: Client): Promise<Archived[]> {
  const rows = await read(c, ArchivedList, { workspace: PI_WORKSPACE, screen: randomUUID() }, async (ref) => {
    const watched = await ref.list.watch(c.ctx);
    try {
      let page = ref.list.value;
      while (page.moreAfter) {
        const shown = page;
        await ref.more(c.ctx);
        page = await until(ref.list, (now) => now !== shown, c.ctx);
      }
      return page.rows.filter((row) => row.kind === SessionWorkspace.name);
    } finally {
      await watched.stop();
    }
  });
  const global = await globalPlace(c);
  const parents = [...new Set(rows.map((row) => row.parent))].filter((parent) => parent !== global);
  const names = new Map(
    await Promise.all(parents.map(async (parent) => [parent, (await infoOf(c, parent)).name] as const)),
  );
  return rows.map(({ workspace, name, parent, archivedAt }) => ({
    id: sessionOf(workspace),
    name: sessionName(name),
    project: names.get(parent) ?? '',
    updated: archivedAt,
    parent,
  }));
}

export const restoreSession = (c: Client, { id, parent }: Archived) => setArchived(c, id, parent, false);
