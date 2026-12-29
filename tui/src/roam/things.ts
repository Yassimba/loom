import {
  type Contract,
  type KindName,
  type ParamsOf,
  PI_WORKSPACE,
  type Reference,
  RolePlaces,
  type SessionId,
  ThingsList,
  until,
  type Watchable,
  Workspace,
  type WorkspaceId,
} from '@earendil-works/pi-roam/v1';
import { ThisDevice } from '@earendil-works/pi-roam/v1/environments';
import { AgentKind, SessionWorkspace } from '@earendil-works/pi-roam/v1/sessions';
import type { Client, Detail, Draft } from '../types.ts';

/** Uses an object of Roam's, then lets go of it. */
export async function read<C extends Contract, T>(
  c: Client,
  contract: C,
  params: ParamsOf<C>,
  use: (ref: Reference<C>) => Promise<T>,
) {
  const ref = await c.host.get(contract, params, c.ctx);
  try {
    return await use(ref);
  } finally {
    ref.release();
  }
}

/** What a member of an object of Roam's holds now. */
export const valueOnce = <T>(c: Client, member: Watchable<T>) => until(member, () => true, c.ctx);

/** Tells `update` a member's value, now and at every change, until `stopped`. */
export async function follow<T>(
  c: Client,
  member: Watchable<T>,
  stopped: Promise<unknown>,
  update: (value: T) => void,
  fail: (error: unknown) => void,
) {
  let open = true;
  void stopped.then(() => (open = false));
  const watch = await member.watch(c.ctx);
  if (open) update(watch.value);
  watch.start(async (call) => {
    if (!open) return;
    if (call.kind === 'failed') fail(call.error);
    else update(call.value);
  });
  await stopped;
  await watch.stop();
}

export const isDraft = (d: Detail | Draft): d is Draft => 'place' in d;
export const placeOf = (d: Detail | Draft): WorkspaceId => (isDraft(d) ? d.place : d.session);

/** Global's own id. `PI_WORKSPACE` stands for it only where Roam reads places and things, not where it offers models or files. */
export const globalPlace = (c: Client) =>
  read(c, Workspace, { workspace: PI_WORKSPACE }, async (ref) => (await valueOnce(c, ref.info)).workspace);

export function places(c: Client, kind: KindName, under = PI_WORKSPACE) {
  return read(
    c,
    RolePlaces,
    { under, kind, containers: false, makes: '', activity: kind === SessionWorkspace.name },
    async (ref) => (await valueOnce(c, ref.list)).rows,
  );
}

function findThing(c: Client, workspace: WorkspaceId, kind: KindName, from: 'here' | '') {
  return read(c, ThingsList, { workspace, kind, from }, async (ref) => {
    const { rows } = await valueOnce(c, ref.list);
    return rows.findLast((row) => row.letIn && !row.hidden)?.thing;
  });
}

export const thingHere = (c: Client, workspace: WorkspaceId, kind: KindName) =>
  findThing(c, workspace, kind, 'here');

/** The thing of `kind` in effect at a place: its own, else the nearest one above it. */
export const nearestThing = (c: Client, workspace: WorkspaceId, kind: KindName) =>
  findThing(c, workspace, kind, '');

export const thisDevice = (c: Client) => thingHere(c, PI_WORKSPACE, ThisDevice.name);

/** Uses the agent of a session. */
export async function agentOf<T>(
  c: Client,
  workspace: SessionId,
  use: (ref: Reference<typeof AgentKind.contract>) => Promise<T>,
) {
  const thing = await thingHere(c, workspace, AgentKind.name);
  if (!thing) throw Error('No accessible agent in this session.');
  return read(c, AgentKind.contract, { workspace, thing }, use);
}
