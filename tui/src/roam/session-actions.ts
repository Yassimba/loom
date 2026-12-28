import { until, Workspace, type SessionId } from '@earendil-works/pi-roam/v1';
import type { Client } from '../types.ts';
import { read } from './sessions.ts';

export async function renameSession(c: Client, workspace: SessionId, name: string) {
  await read(c, Workspace, { workspace }, async (ref) => {
    if (!ref.setName) throw Error('You cannot rename this session.');
    await ref.setName({ name }, c.ctx);
  });
}

export async function archiveSession(c: Client, workspace: SessionId) {
  const parent = await read(c, Workspace, { workspace }, async (ref) => {
    return (await until(ref.info, () => true, c.ctx)).parent;
  });
  if (!parent) throw Error('Cannot find this session’s parent.');
  await read(c, Workspace, { workspace: parent }, async (ref) => {
    if (!ref.archiveWorkspace) throw Error('You cannot archive this session.');
    await ref.archiveWorkspace({ workspace, archived: true }, c.ctx);
  });
}
