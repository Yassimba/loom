import { basename, relative, sep } from 'node:path';
import {
  PI_WORKSPACE,
  QUERY_MAX,
  type SessionId,
  sessionOf,
  until,
  Workspace,
  type WorkspaceId,
} from '@earendil-works/pi-roam/v1';
import { Project } from '@earendil-works/pi-roam/v1/coding';
import type { MachineId } from '@earendil-works/pi-roam/v1/environments';
import type { ConversationKey, Location } from '@earendil-works/pi-roam/v1/harness';
import { SessionDefaultsKind, SessionWorkspace } from '@earendil-works/pi-roam/v1/sessions';
import { SessionSearch } from '../../node_modules/@earendil-works/pi-roam/dist/plugins/search/contract.js';
import type { Client, Detail, Draft, Session } from '../types.ts';
import { agentOf, isDraft, nearestThing, places, read, thingHere, thisMac, valueOnce } from './things.ts';

export async function localFolder(c: Client, d: Detail | Draft) {
  if (d.location && d.location.machine === (await thisMac(c))) return d.location.folder;
}

// What Roam calls a session until its first message names it.
const UNNAMED = 'New session';
/** A session's name, or an empty one while Roam has not named it. */
export const sessionName = (name: string) => (name === UNNAMED ? '' : name);

export async function listSessions(c: Client): Promise<Session[]> {
  const rows = await places(c, SessionWorkspace.name);
  return rows
    .map((row) => ({
      id: sessionOf(row.workspace),
      name: sessionName(row.name),
      project: row.path.at(-2)?.name ?? '',
      updated: row.activity?.touchedAt ?? 0,
    }))
    .sort((a, b) => b.updated - a.updated);
}

/** The sessions in whose messages every word of `query` appears. */
export function searchSessions(c: Client, query: string): Promise<SessionId[]> {
  return read(c, SessionSearch, {}, async (ref) => {
    const hits = await ref.search({ query: query.slice(0, QUERY_MAX), limit: 100 }, c.ctx);
    return [...new Set(hits.map((hit) => hit.session))];
  });
}

async function projectAt(c: Client, cwd: string) {
  const machine = await thisMac(c);
  if (!machine) return;
  const projects = await places(c, Project.name);
  const matches = await Promise.all(
    projects.map(async ({ workspace, name }) => {
      const thing = await thingHere(c, workspace, SessionDefaultsKind.name);
      if (!thing) return;
      return read(c, SessionDefaultsKind.contract, { workspace, thing }, async (ref) => {
        if (!ref.defaults) return;
        const choice = (await valueOnce(c, ref.defaults)).location;
        if (choice?.kind !== 'folder' || choice.location.machine !== machine) return;
        const { folder } = choice.location;
        const sub = relative(folder, cwd);
        if (sub === '..' || sub.startsWith('..' + sep)) return;
        return { workspace, name, folder, machine: choice.location.machine };
      });
    }),
  );
  const sorted = matches.filter((m) => m !== undefined).sort((a, b) => b.folder.length - a.folder.length);
  if (sorted[0] && sorted[0].folder === sorted[1]?.folder)
    throw Error(`Multiple Roam projects use ${sorted[0].folder}. Choose a session explicitly.`);
  return sorted[0];
}

export async function latest(c: Client, rows: Session[], cwd: string): Promise<Session | undefined> {
  const project = await projectAt(c, cwd);
  if (!project) return;
  const sessions = await places(c, SessionWorkspace.name, project.workspace);
  const ids = new Set(
    sessions.filter((s) => s.path.at(-2)?.workspace === project.workspace).map((s) => s.workspace),
  );
  return rows.filter((s) => ids.has(s.id)).sort((a, b) => b.updated - a.updated)[0];
}

async function startsWith(c: Client, workspace: WorkspaceId) {
  const thing = await nearestThing(c, workspace, SessionDefaultsKind.name);
  const choice = thing
    ? await read(c, SessionDefaultsKind.contract, { workspace, thing }, async (ref) =>
        ref.defaults ? (await valueOnce(c, ref.defaults)).model : null,
      )
    : null;
  return {
    model: choice ? `${choice.provider}/${choice.model}` : '',
    thinking: choice?.thinking ?? 'off',
    autoCompact: true,
    folders: [],
  };
}

/** A new session in `cwd`, not made yet. */
export async function draftHere(c: Client, cwd: string): Promise<Draft> {
  const machine = await thisMac(c);
  if (!machine) throw Error('Roam does not offer this Mac.');
  const project = await projectAt(c, cwd);
  const place = project?.workspace ?? PI_WORKSPACE;
  const location = { machine: machine as string as MachineId, folder: cwd as Location['folder'] };
  return { place, project: project?.name, location, ...(await startsWith(c, place)) };
}

/** A new session in the same project and folder as session `id`, not made yet. */
export async function draftBeside(c: Client, id: SessionId): Promise<Draft> {
  const row = (await places(c, SessionWorkspace.name)).find((r) => r.workspace === id);
  const parent = row?.path.at(-2);
  if (!parent) throw Error('Cannot find the active session’s parent. Use /resume.');
  const { location } = await detail(c, id);
  if (!location) throw Error('The active session has no working folder.');
  const place = parent.workspace;
  return { place, project: parent.name, location, ...(await startsWith(c, place)) };
}

/** Makes the session a draft describes. `confirm` is asked before its folder becomes a project. */
export async function createSession(
  c: Client,
  draft: Draft,
  confirm: (name: string) => Promise<boolean>,
): Promise<Session | undefined> {
  if (draft.project !== undefined) return makeSession(c, draft.place, draft.project, draft);
  const folder = draft.location?.folder ?? '';
  let project = await projectAt(c, folder);
  if (!project) {
    const name = basename(folder) || 'Root';
    if (!(await confirm(name))) return;
    project = await projectAt(c, folder);
    if (!project) {
      const created = await read(c, Workspace, { workspace: PI_WORKSPACE }, async (root) => {
        if (!root.makeWorkspace) throw Error('No permission to create a project in Global.');
        return root.makeWorkspace({ kind: Project.name, name, input: { folder } }, c.ctx);
      });
      return makeSession(c, created.workspace, name, draft);
    }
  }
  return makeSession(c, project.workspace, project.name, draft);
}

function makeSession(
  c: Client,
  workspace: WorkspaceId,
  project: string,
  { location, picked }: Draft,
): Promise<Session> {
  return read(c, Workspace, { workspace }, async (ref) => {
    if (!ref.makeWorkspace) throw Error(`Cannot create a session in ${project}.`);
    const result = await ref.makeWorkspace(
      {
        kind: SessionWorkspace.name,
        name: UNNAMED,
        input: {
          nameFromFirstMessage: true,
          ...(location ? { location: { kind: 'folder' as const, location } } : {}),
          ...(picked ? { model: picked } : {}),
        },
      },
      c.ctx,
    );
    return { id: sessionOf(result.workspace), name: '', project, updated: Date.now() };
  });
}

/** A conversation of a session: the subagent's asked for, or its main one. */
export async function detail(c: Client, session: SessionId, subagent?: ConversationKey): Promise<Detail> {
  return agentOf(c, session, async (ref) => {
    const conversation = subagent ?? (await until(ref.main, (key) => key !== null, c.ctx));
    if (!conversation) throw Error('Session has no main conversation.');
    const own = (await valueOnce(c, ref.settings)).rows.find((s) => s.conversation === conversation);
    // What a subagent took over from the agent that started it, which is not always what the session starts with.
    const used =
      subagent && (await valueOnce(c, ref.conversations)).rows.find((row) => row.conversation === subagent);
    const choice = own?.model ?? used?.model ?? (await valueOnce(c, ref.model));
    const location = own?.location ?? used?.location ?? (await valueOnce(c, ref.location));
    const model = choice ? `${choice.provider}/${choice.model}` : '';
    return {
      session,
      conversation,
      location,
      model,
      thinking: choice?.thinking ?? 'off',
      autoCompact: own?.compaction?.modelOverrides?.[model]?.enabled ?? own?.compaction?.enabled ?? true,
    };
  });
}

/** Turns automatic compaction on or off for the session, keeping its own limits. */
export async function setAutoCompact(c: Client, d: Detail | Draft, enabled: boolean): Promise<void> {
  if (!isDraft(d))
    await agentOf(c, d.session, async (ref) => {
      if (!ref.setCompaction) throw Error('You cannot change this session’s compaction.');
      const { rows } = await valueOnce(c, ref.settings);
      const own = rows.find((s) => s.conversation === d.conversation)?.compaction;
      const compaction = { ...own, enabled };
      await ref.setCompaction({ conversation: d.conversation, compaction }, c.ctx);
    });
  d.autoCompact = enabled;
}
