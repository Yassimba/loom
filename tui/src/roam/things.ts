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

export const isDraft = (d: Detail | Draft): d is Draft => 'place' in d;
export const placeOf = (d: Detail | Draft): WorkspaceId => (isDraft(d) ? d.place : d.session);

/** Roam offers no machine and no models outside a project. */
export function inProject(d: Detail | Draft) {
  if (isDraft(d) && d.project === undefined)
    throw Error('This folder is no Roam project yet. Send a first message, then try again.');
}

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

export const thisMac = (c: Client) => thingHere(c, PI_WORKSPACE, ThisDevice.name);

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
