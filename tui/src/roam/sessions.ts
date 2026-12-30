import {
  pathBelow,
  PI_WORKSPACE,
  QUERY_MAX,
  type SessionId,
  sessionOf,
  until,
  Workspace,
  type WorkspaceId,
} from '@earendil-works/pi-roam/v1';
import { messages, Project } from '@earendil-works/pi-roam/v1/coding';
import type { MachineId } from '@earendil-works/pi-roam/v1/environments';
import type { ConversationKey, Location } from '@earendil-works/pi-roam/v1/harness';
import { SessionDefaultsKind, SessionWorkspace } from '@earendil-works/pi-roam/v1/sessions';
import { SessionSearch } from '@earendil-works/pi-roam/v1/search';
import type { Client, Detail, Draft, Session } from '../types.ts';
import { onMachine } from './files.ts';
import {
  agentOf,
  globalPlace,
  isDraft,
  nearestThing,
  places,
  read,
  thingHere,
  thisDevice,
  valueOnce,
} from './things.ts';

export async function localFolder(c: Client, d: Detail | Draft) {
  if (d.location?.folder && d.location.machine === (await thisDevice(c))) return d.location.folder;
}

// Roam's name for a session before its first message.
const UNNAMED = messages('newSession');
export const sessionName = (name: string) => (name === UNNAMED ? '' : name);

export async function listSessions(c: Client): Promise<Session[]> {
  const [rows, global] = await Promise.all([places(c, SessionWorkspace.name), globalPlace(c)]);
  return rows
    .map((row) => {
      const parent = row.path.at(-2);
      return {
        id: sessionOf(row.workspace),
        name: sessionName(row.name),
        project: parent && parent.workspace !== global ? parent.name : '',
        updated: row.activity?.touchedAt ?? 0,
      };
    })
    .sort((a, b) => b.updated - a.updated);
}

export function searchSessions(c: Client, query: string): Promise<SessionId[]> {
  return read(c, SessionSearch, {}, async (ref) => {
    const hits = await ref.search({ query: query.slice(0, QUERY_MAX), limit: 100 }, c.ctx);
    return [...new Set(hits.map((hit) => hit.session))];
  });
}

async function projectsAt(c: Client, at: Location) {
  const projects = await places(c, Project.name);
  const matches = await Promise.all(
    projects.map(async ({ workspace, name }) => {
      const thing = await thingHere(c, workspace, SessionDefaultsKind.name);
      if (!thing) return;
      return read(c, SessionDefaultsKind.contract, { workspace, thing }, async (ref) => {
        if (!ref.defaults) return;
        const choice = (await valueOnce(c, ref.defaults)).location;
        if (choice?.kind !== 'folder' || choice.location.machine !== at.machine) return;
        const { folder } = choice.location;
        if (!pathBelow(folder, at.folder)) return;
        return { workspace, name, folder };
      });
    }),
  );
  const found = matches.filter((m) => m !== undefined);
  const deepest = Math.max(...found.map(({ folder }) => folder.length));
  return found.filter(({ folder }) => folder.length === deepest);
}

async function projectAt(c: Client, at: Location) {
  const [project, other] = await projectsAt(c, at);
  if (project && other)
    throw Error(`Several projects use ${project.folder}. Run loom -r to choose one of their sessions.`);
  return project;
}

async function onThisDevice(c: Client, folder: string): Promise<Location> {
  const machine = await thisDevice(c);
  if (!machine) throw Error('Pi Roam cannot work on this computer.');
  return { machine: machine as string as MachineId, folder: folder as Location['folder'] };
}

export async function latest(c: Client, rows: Session[], cwd: string): Promise<Session | undefined> {
  if (!(await thisDevice(c))) return;
  const here = await onThisDevice(c, cwd);
  const projects = await projectsAt(c, here);
  if (projects.length === 0) {
    for (const row of rows.filter((s) => !s.project).sort((a, b) => b.updated - a.updated)) {
      const at = await agentOf(c, row.id, (ref) => valueOnce(c, ref.location)).catch(() => null);
      if (at?.machine === here.machine && at.folder === cwd) return row;
    }
    return;
  }
  const inside = await Promise.all(
    projects.map(async ({ workspace }) =>
      (await places(c, SessionWorkspace.name, workspace)).filter((s) => s.path.at(-2)?.workspace === workspace),
    ),
  );
  const ids = new Set(inside.flat().map((s) => s.workspace));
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

/** With `orGlobal`, a folder that several projects share gets a draft in Global instead of an error. */
export async function draftHere(c: Client, cwd: string, orGlobal = false): Promise<Draft> {
  const location = await onThisDevice(c, cwd);
  const projects = orGlobal ? await projectsAt(c, location) : [await projectAt(c, location)];
  const project = projects.length === 1 ? projects[0] : undefined;
  const place = project?.workspace ?? (await globalPlace(c));
  return { place, project: project?.name ?? '', location, ...(await startsWith(c, place)) };
}

const scratchRoot = (c: Client, d: Detail | Draft) =>
  onMachine(c, d, async (files) => {
    const home = await valueOnce(c, files.home);
    if (home.kind !== 'found') throw Error('Pi Roam cannot find its folder for scratch chats.');
    return home.scratch;
  });

export async function inScratch(c: Client, d: Detail) {
  return !!d.location && pathBelow(await scratchRoot(c, d), d.location.folder);
}

const toScratch = async (c: Client, draft: Draft): Promise<Draft> => ({
  ...draft,
  scratch: await scratchRoot(c, draft),
  location: draft.location && { ...draft.location, folder: '' as Location['folder'] },
});

export async function draftScratch(c: Client): Promise<Draft> {
  const place = await globalPlace(c);
  const location = await onThisDevice(c, '');
  return toScratch(c, { place, project: '', location, ...(await startsWith(c, place)) });
}

export async function draftBeside(c: Client, id: SessionId): Promise<Draft> {
  const row = (await places(c, SessionWorkspace.name)).find((r) => r.workspace === id);
  const parent = row?.path.at(-2);
  if (!parent) throw Error('Cannot find the active session’s parent. Use /resume.');
  const beside = await detail(c, id);
  const { location } = beside;
  if (!location) throw Error('The active session has no working folder.');
  const place = parent.workspace;
  const project = place === (await globalPlace(c)) ? '' : parent.name;
  const draft: Draft = { place, project, location, ...(await startsWith(c, place)) };
  return (await inScratch(c, beside).catch(() => false)) ? toScratch(c, draft) : draft;
}

export async function projectFor(c: Client, location: Location, name: string) {
  const found = await projectAt(c, location);
  if (found) return found;
  const made = await read(c, Workspace, { workspace: PI_WORKSPACE }, async (global) => {
    if (!global.makeWorkspace) throw Error('You cannot create a project in Global.');
    return global.makeWorkspace({ kind: Project.name, name, input: location }, c.ctx);
  });
  return { workspace: made.workspace, name };
}

export async function moveToProject(c: Client, workspace: SessionId, project: WorkspaceId) {
  await read(c, Workspace, { workspace: PI_WORKSPACE }, async (global) => {
    if (!global.moveWorkspace) throw Error('You cannot move sessions out of Global.');
    await global.moveWorkspace({ workspace, to: project }, c.ctx);
  });
}

export function createSession(c: Client, { place, project, location, picked }: Draft): Promise<Session> {
  return read(c, Workspace, { workspace: place }, async (ref) => {
    if (!ref.makeWorkspace) throw Error(`You cannot create a session in ${project || 'Global'}.`);
    const result = await ref.makeWorkspace(
      {
        kind: SessionWorkspace.name,
        name: UNNAMED,
        input: {
          nameFromFirstMessage: true,
          ...(location && {
            location: location.folder
              ? { kind: 'folder' as const, location }
              : { kind: 'scratch' as const, machine: location.machine },
          }),
          ...(picked ? { model: picked } : {}),
        },
      },
      c.ctx,
    );
    return { id: sessionOf(result.workspace), name: '', project, updated: Date.now() };
  });
}

export async function detail(c: Client, session: SessionId, subagent?: ConversationKey): Promise<Detail> {
  return agentOf(c, session, async (ref) => {
    const conversation = subagent ?? (await until(ref.main, (key) => key !== null, c.ctx));
    if (!conversation) throw Error('Session has no main conversation.');
    const own = (await valueOnce(c, ref.settings)).rows.find((s) => s.conversation === conversation);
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
