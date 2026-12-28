import { basename, relative, sep } from 'node:path';
import {
  listOf,
  obj,
  plugin,
  QUERY_MAX,
  Server,
  str,
  type Contract,
  type KindName,
  type ParamsOf,
  PI_WORKSPACE,
  type Reference,
  RolePlaces,
  type SessionId,
  sessionOf,
  ThingsList,
  until,
  Workspace,
  type WorkspaceId,
} from '@earendil-works/pi-roam/v1';
import { Project } from '@earendil-works/pi-roam/v1/coding';
import { type MachineId, ThisDevice } from '@earendil-works/pi-roam/v1/environments';
import { type Location, THINKING_LEVELS } from '@earendil-works/pi-roam/v1/harness';
import {
  ModelInfo,
  ModelsRefreshedAt,
  ProviderId,
  SessionModels,
} from '@earendil-works/pi-roam/v1/providers';
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from '@earendil-works/pi-roam/v1/sessions';
import { SessionSearch } from '../../node_modules/@earendil-works/pi-roam/dist/plugins/search/contract.js';
import { preferences, savePreferences } from './preferences.ts';
import type { Client, Detail, Draft, ModelEntry, ModelFacts, Session } from '../types.ts';

// SessionModels.list is worker-only. This is the Roam 1.10 picker wire contract.
const ModelProviderModels = plugin('pi.providers').remote('model-provider-models', {
  version: 1,
  params: { provider: ProviderId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: { providerName: str(), refreshedAt: ModelsRefreshedAt, defined: str(), models: listOf(ModelInfo) },
});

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

export const isDraft = (d: Detail | Draft): d is Draft => 'place' in d;
export const placeOf = (d: Detail | Draft): WorkspaceId => (isDraft(d) ? d.place : d.session);

/** Roam offers no machine and no models outside a project. */
export function inProject(d: Detail | Draft) {
  if (isDraft(d) && d.project === undefined)
    throw Error('This folder is no Roam project yet. Send a first message, then try again.');
}

function places(c: Client, kind: KindName, under = PI_WORKSPACE) {
  return read(
    c,
    RolePlaces,
    { under, kind, containers: false, makes: '', activity: kind === SessionWorkspace.name },
    async (ref) => (await until(ref.list, () => true, c.ctx)).rows,
  );
}

async function thingHere(c: Client, workspace: WorkspaceId, kind: KindName) {
  return read(c, ThingsList, { workspace, kind, from: 'here' }, async (ref) => {
    const { rows } = await until(ref.list, () => true, c.ctx);
    return rows.find((row) => row.letIn && !row.hidden)?.thing;
  });
}

export async function localFolder(c: Client, d: Detail | Draft) {
  if (d.location && d.location.machine === (await thingHere(c, PI_WORKSPACE, ThisDevice.name)))
    return d.location.folder;
}

// What Roam calls a session until its first message names it. To Loom such a session has no name.
export const UNNAMED = 'New session';

export async function listSessions(c: Client): Promise<Session[]> {
  const rows = await places(c, SessionWorkspace.name);
  return rows
    .map((row) => ({
      id: sessionOf(row.workspace),
      name: row.name === UNNAMED ? '' : row.name,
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
  const machine = await thingHere(c, PI_WORKSPACE, ThisDevice.name);
  if (!machine) return;
  const projects = await places(c, Project.name);
  const matches = await Promise.all(
    projects.map(async ({ workspace, name }) => {
      const thing = await thingHere(c, workspace, SessionDefaultsKind.name);
      if (!thing) return;
      return read(c, SessionDefaultsKind.contract, { workspace, thing }, async (ref) => {
        if (!ref.defaults) return;
        const choice = (await until(ref.defaults, () => true, c.ctx)).location;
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
  const kind = SessionDefaultsKind.name;
  const nearest = await read(c, ThingsList, { workspace, kind, from: '' }, async (ref) =>
    (await until(ref.list, () => true, c.ctx)).rows.findLast((row) => row.letIn && !row.hidden),
  );
  const choice = nearest
    ? await read(c, SessionDefaultsKind.contract, { workspace, thing: nearest.thing }, async (ref) =>
        ref.defaults ? (await until(ref.defaults, () => true, c.ctx)).model : null,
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
  const machine = await thingHere(c, PI_WORKSPACE, ThisDevice.name);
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

async function agent<T>(
  c: Client,
  workspace: SessionId,
  use: (ref: Reference<typeof AgentKind.contract>) => Promise<T>,
) {
  const thing = await thingHere(c, workspace, AgentKind.name);
  if (!thing) throw Error('No accessible agent in this session.');
  return read(c, AgentKind.contract, { workspace, thing }, use);
}

export async function detail(c: Client, session: SessionId): Promise<Detail> {
  return agent(c, session, async (ref) => {
    const conversation = await until(ref.main, (key) => key !== null, c.ctx);
    if (!conversation) throw Error('Session has no main conversation.');
    const own = (await until(ref.settings, () => true, c.ctx)).rows.find(
      (s) => s.conversation === conversation,
    );
    const choice = own?.model ?? (await until(ref.model, () => true, c.ctx));
    const location = own?.location ?? (await until(ref.location, () => true, c.ctx));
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

/** The models this session may use. */
export async function models(c: Client, d: Detail | Draft): Promise<ModelEntry[]> {
  inProject(d);
  return read(
    c,
    SessionModels,
    { workspace: placeOf(d), agents: isDraft(d) ? 'new' : 'own' },
    async (ref) => {
      await until(ref.complete, Boolean, c.ctx);
      const providers = await until(ref.providers, () => true, c.ctx);
      const groups = await Promise.all(
        providers.map((provider) =>
          read(c, ModelProviderModels, { provider }, async (source) => {
            const { rows } = await until(source.models, () => true, c.ctx);
            const providerName = await until(source.providerName, () => true, c.ctx);
            return rows.map(({ model, name, reasoning, contextWindow }) => ({
              key: `${provider}/${model}`,
              provider,
              providerName,
              model,
              name,
              reasoning,
              contextWindow,
            }));
          }),
        ),
      );
      return groups.flat();
    },
  );
}

/** What the footer shows of the session's model, or nothing while it has none or it is no longer offered. */
export async function modelFacts(c: Client, d: Detail | Draft): Promise<ModelFacts | undefined> {
  const entries = await models(c, d);
  const entry = entries.find((row) => row.key === d.model);
  if (!entry) return;
  return {
    model: entry.model,
    provider: entry.providerName,
    providers: new Set(entries.map((row) => row.provider)).size,
    reasoning: entry.reasoning,
    contextWindow: entry.contextWindow,
  };
}

async function offered(c: Client, d: Detail | Draft, key: string) {
  const entry = (await models(c, d)).find((row) => row.key === key);
  if (!entry) throw Error(`Model not offered: ${key}`);
  return entry;
}

export async function setModel(c: Client, d: Detail | Draft, model: string): Promise<void> {
  await select(c, d, await offered(c, d, model));
}

/** Moves to the next of `entries` in `scope`, or of all of them when the scope is empty or none of it is offered. */
export async function cycleModel(
  c: Client,
  d: Detail | Draft,
  entries: ModelEntry[],
  step: 1 | -1,
  scope: string[],
): Promise<void> {
  const byKey = new Map(entries.map((row) => [row.key, row]));
  const scoped = scope.map((key) => byKey.get(key)).filter((row) => row !== undefined);
  const choices = scoped.length ? scoped : entries;
  if (!choices.length) throw Error('No models available to cycle.');
  const index = choices.findIndex((row) => row.key === d.model);
  const start = index < 0 && step === -1 ? 0 : index;
  const next = choices[(start + step + choices.length) % choices.length];
  if (next.key !== d.model) await select(c, d, next);
}

// Roam exposes only the reasoning flag to clients, so follow its picker's level list.
async function thinkingModel(c: Client, d: Detail | Draft) {
  const entry = await offered(c, d, d.model);
  if (!entry.reasoning) throw Error(`${d.model} does not support thinking.`);
  return entry;
}

export async function cycleThinking(c: Client, d: Detail | Draft): Promise<void> {
  const entry = await thinkingModel(c, d);
  const index = THINKING_LEVELS.findIndex((level) => level === d.thinking);
  await select(c, d, entry, THINKING_LEVELS[(index + 1) % THINKING_LEVELS.length]);
}

export async function setThinking(c: Client, d: Detail | Draft, level: string): Promise<void> {
  if (!THINKING_LEVELS.some((known) => known === level)) throw Error(`Unknown thinking level: ${level}`);
  await select(c, d, await thinkingModel(c, d), level);
}

export async function saveThinking(c: Client, d: Detail | Draft): Promise<void> {
  await thinkingModel(c, d);
  const data = preferences();
  data.thinking[d.model] = d.thinking;
  savePreferences(data);
}

/** Turns automatic compaction on or off for the session, keeping its own limits. */
export async function setAutoCompact(c: Client, d: Detail | Draft, enabled: boolean): Promise<void> {
  if (!isDraft(d))
    await agent(c, d.session, async (ref) => {
      if (!ref.setCompaction) throw Error('You cannot change this session’s compaction.');
      const { rows } = await until(ref.settings, () => true, c.ctx);
      const own = rows.find((s) => s.conversation === d.conversation)?.compaction;
      const compaction = { ...own, enabled };
      await ref.setCompaction({ conversation: d.conversation, compaction }, c.ctx);
    });
  d.autoCompact = enabled;
}

async function select(
  c: Client,
  d: Detail | Draft,
  entry: ModelEntry,
  requested = preferences().thinking[entry.key] ?? d.thinking,
) {
  const thinking = entry.reasoning ? (THINKING_LEVELS.find((level) => level === requested) ?? 'off') : 'off';
  if (isDraft(d)) {
    d.picked = { provider: entry.provider, model: entry.model, thinking };
    d.model = entry.key;
    d.thinking = thinking;
    return;
  }
  await agent(c, d.session, async (ref) => {
    if (!ref.setModel) throw Error('You cannot change this session’s model.');
    await ref.setModel(
      { conversation: d.conversation, model: { provider: entry.provider, model: entry.model, thinking } },
      c.ctx,
    );
  });
}
