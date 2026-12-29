import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKGROUND_CONTEXT,
  constant,
  PI_WORKSPACE,
  RolePlaces,
  ThingsList,
  Workspace,
  type Contract,
  type JsonValue,
  type SessionId,
} from '@earendil-works/pi-roam/v1';
import { Project } from '@earendil-works/pi-roam/v1/coding';
import { ThisDevice } from '@earendil-works/pi-roam/v1/environments';
import { Files } from '@earendil-works/pi-roam/v1/files';
import type { Location } from '@earendil-works/pi-roam/v1/harness';
import { SessionModels } from '@earendil-works/pi-roam/v1/providers';
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from '@earendil-works/pi-roam/v1/sessions';
import type { Client } from '../src/types.ts';
import {
  cycleModel,
  cycleThinking,
  modelFacts,
  models,
  saveThinking,
  setModel,
  setThinking,
} from '../src/roam/models.ts';
import {
  createSession,
  detail,
  draftBeside,
  draftHere,
  draftScratch,
  latest,
  listSessions,
  projectFor,
} from '../src/roam/sessions.ts';
import { preferences, saveScope } from '../src/roam/preferences.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'loom-prefs-'));
process.env.HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));

const thinkingLevels = ['off', 'low', 'high'];
function fixture() {
  const writes: unknown[] = [];
  const folders: Record<string, string> = {
    outer: '/work',
    inner: '/work/app',
    prefix: '/work/application',
    remote: '/work/app/src',
  };
  const sessions = [
    ['inner', 'one', 1],
    ['outer', 'two', 5],
    ['inner', 'three', 4],
    ['global', 'loose', 2],
    ['global', 'scratched', 3],
  ] as const;
  const host = {
    async get(type: Contract, p: Record<string, string>) {
      const list = (rows: JsonValue[]) => ({ list: constant({ rows }) });
      const data = () => {
        if (type === RolePlaces) {
          if (p.kind === Project.name)
            return list(Object.keys(folders).map((workspace) => ({ workspace, name: 'Same name' })));
          assert.equal(p.kind, SessionWorkspace.name);
          return list(
            sessions
              .filter(([parent]) => p.under === PI_WORKSPACE || p.under === parent)
              .map(([parent, workspace, touchedAt]) => ({
                workspace,
                name: workspace,
                path: [
                  { workspace: parent, name: 'Same name' },
                  { workspace, name: workspace },
                ],
                activity: { touchedAt },
              })),
          );
        }
        if (type === ThingsList)
          return list([{ thing: p.kind === ThisDevice.name ? 'local' : 'thing', letIn: true }]);
        if (type === SessionDefaultsKind.contract)
          return {
            defaults: constant({
              model: { provider: 'a', model: 'org/id', thinking: 'high' },
              location: {
                kind: 'folder',
                location: {
                  machine: p.workspace === 'remote' ? 'ssh' : 'local',
                  folder: folders[p.workspace],
                },
              },
            }),
          };
        if (type === Files)
          return { home: constant({ kind: 'found', home: '/home/me', scratch: '/scratch' }) };
        if (type === Workspace)
          return {
            info: constant({ workspace: p.workspace || 'global' }),
            makeWorkspace: async (input: unknown) => {
              writes.push([p.workspace, input]);
              return { workspace: 'new' };
            },
          };
        if (type === AgentKind.contract)
          return {
            main: constant('7'),
            location: constant(
              {
                loose: { machine: 'local', folder: '/outside' },
                scratched: { machine: 'local', folder: '/scratch/1' },
              }[p.workspace] ?? { machine: 'ssh', folder: '/remote/nested' },
            ),
            settings: constant({
              rows: [{ conversation: '7', model: { provider: 'a', model: 'old', thinking: 'high' } }],
            }),
            setModel: async (input: unknown) => writes.push(input),
          };
        if (type === SessionModels) return { complete: constant(true), providers: constant(['a', 'b']) };
        assert.equal(type.name, 'pi.providers.model-provider-models');
        return {
          providerName: constant(`Provider ${p.provider}`),
          models: constant({
            rows: [{ model: 'org/id', name: 'Model', thinkingLevels, contextWindow: 200000 }],
          }),
        };
      };
      return { ...data(), release() {} };
    },
  };
  return { c: { host, ctx: BACKGROUND_CONTEXT } as unknown as Client, writes };
}

test('latest uses the deepest local project id, not a duplicate name or remote path', async () => {
  const { c } = fixture();
  const rows = await listSessions(c);
  assert.deepEqual(
    rows.map((s) => s.id),
    ['two', 'three', 'scratched', 'loose', 'one'],
  );
  assert.equal(rows.find((s) => s.id === 'loose')?.project, '', 'Global is no project');
  assert.equal((await latest(c, rows, '/work/app/src'))?.id, 'three');
  assert.equal((await latest(c, rows, '/work/apps'))?.id, 'two');
  assert.equal(
    (await latest(c, rows, '/outside'))?.id,
    'loose',
    'without a project, the folder itself counts',
  );
  assert.equal(await latest(c, rows, '/outside/below'), undefined);
});

test('creation only writes a session, in the requested folder', async () => {
  const { c, writes } = fixture();

  const cwd = '/work/app/src';
  assert.equal((await createSession(c, await draftHere(c, cwd)))?.id, 'new');
  assert.deepEqual(writes, [
    [
      'inner',
      {
        kind: SessionWorkspace.name,
        name: 'New session',
        input: {
          nameFromFirstMessage: true,
          location: { kind: 'folder', location: { machine: 'local', folder: cwd } },
        },
      },
    ],
  ]);
});

test('model picker disambiguates providers and configures the actual main conversation', async () => {
  const { c, writes } = fixture();
  const d = await detail(c, 's' as SessionId);
  assert.equal(d.model, 'a/old');
  assert.deepEqual(
    (await models(c, d)).map((entry) => entry.key),
    ['a/org/id', 'b/org/id'],
  );
  assert.deepEqual(await modelFacts(c, { ...d, model: 'b/org/id' }), {
    model: 'org/id',
    provider: 'Provider b',
    piProvider: 'provider-b',
    providers: 2,
    thinkingLevels,
    contextWindow: 200000,
  });
  assert.equal(await modelFacts(c, d), undefined, 'a model no longer offered has nothing to show');
  await assert.rejects(setModel(c, d, 'org/id'), /not offered/);
  await setModel(c, d, 'b/org/id');
  assert.deepEqual(writes, [
    { conversation: '7', model: { provider: 'b', model: 'org/id', thinking: 'high' } },
  ]);
});

const made = (writes: unknown[]) =>
  (writes as [string, { input: { location: unknown } }][]).map(([place, { input }]) => [
    place,
    input.location,
  ]);

test('a folder outside every project gets a session in Global, with models before its first message', async () => {
  const { c, writes } = fixture();
  const draft = await draftHere(c, '/outside');
  assert.deepEqual([draft.place, draft.project], ['global', '']);
  assert.equal((await models(c, draft)).length, 2);
  await createSession(c, draft);
  assert.deepEqual(made(writes), [
    ['global', { kind: 'folder', location: { machine: 'local', folder: '/outside' } }],
  ]);
});

test('a scratch session asks Roam for a new folder, and /new after one asks for another', async () => {
  const { c, writes } = fixture();
  const scratch = { kind: 'scratch', machine: 'local' };
  const draft = await draftScratch(c);
  assert.equal(draft.scratch, '/scratch');
  await createSession(c, draft);
  await createSession(c, await draftBeside(c, 'scratched' as SessionId));
  await createSession(c, await draftBeside(c, 'loose' as SessionId));
  assert.deepEqual(made(writes), [
    ['global', scratch],
    ['global', scratch],
    ['global', { kind: 'folder', location: { machine: 'local', folder: '/outside' } }],
  ]);
});

test('a folder’s project is found before one is made', async () => {
  const { c, writes } = fixture();
  const at = (folder: string) => ({ machine: 'local', folder }) as unknown as Location;
  assert.equal((await projectFor(c, at('/work/app/src'), 'src')).workspace, 'inner');
  assert.deepEqual(writes, []);
  assert.deepEqual(await projectFor(c, at('/outside'), 'Mine'), { workspace: 'new', name: 'Mine' });
  assert.deepEqual(writes, [[PI_WORKSPACE, { kind: Project.name, name: 'Mine', input: at('/outside') }]]);
});

test('a model and thinking level chosen before the first message go into the session it makes', async (t) => {
  const { c, writes } = fixture();
  const draft = await draftHere(c, '/work/app');
  assert.equal(draft.model, 'a/org/id', 'it starts with the project’s model');
  await setModel(c, draft, 'b/org/id');
  await setThinking(c, draft, 'low');
  assert.deepEqual([draft.model, draft.thinking, writes], ['b/org/id', 'low', []]);
  await createSession(c, draft);
  const [, made] = writes[0] as [string, { input: { model: unknown } }];
  assert.deepEqual(made.input.model, { provider: 'b', model: 'org/id', thinking: 'low' });
});
test('/new uses the active parent and machine, not the launch directory', async () => {
  const { c, writes } = fixture();
  const draft = await draftBeside(c, 'one' as SessionId);
  assert.deepEqual(writes, [], 'nothing is made before the first message');
  await createSession(c, draft);
  assert.deepEqual(writes, [
    [
      'inner',
      {
        kind: SessionWorkspace.name,
        name: 'New session',
        input: {
          nameFromFirstMessage: true,
          location: { kind: 'folder', location: { machine: 'ssh', folder: '/remote/nested' } },
        },
      },
    ],
  ]);
});

test('model and thinking shortcuts cycle, wrap, honour the saved scope and remember a level per model', async () => {
  const { c, writes } = fixture();
  const d = await detail(c, 's' as SessionId);
  const entries = await models(c, d);
  const chosen = () => {
    const { model } = writes.at(-1) as { model: { provider: string; model: string; thinking: string } };
    return `${model.provider}/${model.model} ${model.thinking}`;
  };
  await cycleModel(c, { ...d, model: 'a/org/id' }, entries, 1, []);
  assert.equal(chosen(), 'b/org/id high');
  await cycleModel(c, { ...d, model: 'a/org/id' }, entries, -1, []);
  assert.equal(chosen(), 'b/org/id high');
  await cycleThinking(c, { ...d, model: 'a/org/id', thinking: 'max' });
  assert.equal(chosen(), 'a/org/id off', 'it ran at its highest, so off is next');
  await cycleThinking(c, { ...d, model: 'a/org/id', thinking: 'minimal' });
  assert.equal(chosen(), 'a/org/id high', 'it ran at low');
  await assert.rejects(
    setThinking(c, { ...d, model: 'a/org/id' }, 'medium'),
    /these thinking levels: off, low, high/,
  );
  saveThinking({ ...d, model: 'b/org/id', thinking: 'low' });
  await cycleModel(c, { ...d, model: 'a/org/id' }, entries, 1, []);
  assert.equal(chosen(), 'b/org/id low');
  assert.equal(preferences().scope, undefined, 'remembering a level saves no scope');
  saveScope(['a/org/id', 'gone/model']);
  const scope = preferences().scope!;
  const before = writes.length;
  await cycleModel(c, { ...d, model: 'a/org/id' }, entries, 1, scope);
  assert.equal(writes.length, before, 'a scope of one model has nowhere to cycle to');
  await cycleModel(c, { ...d, model: 'b/org/id' }, entries, 1, []);
  assert.equal(chosen(), 'a/org/id high');
  await cycleModel(c, { ...d, model: 'a/org/id' }, entries, 1, ['gone/model']);
  assert.equal(chosen(), 'b/org/id low', 'a scope with nothing on offer is no scope');
});
