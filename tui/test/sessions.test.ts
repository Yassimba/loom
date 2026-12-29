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
import { createSession, detail, draftBeside, draftHere, latest, listSessions } from '../src/roam/sessions.ts';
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
        if (type === Workspace)
          return {
            makeWorkspace: async (input: unknown) => {
              writes.push([p.workspace, input]);
              return { workspace: 'new' };
            },
          };
        if (type === AgentKind.contract)
          return {
            main: constant('7'),
            location: constant({ machine: 'ssh', folder: '/remote/nested' }),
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
    ['two', 'three', 'one'],
  );
  assert.equal((await latest(c, rows, '/work/app/src'))?.id, 'three');
  assert.equal((await latest(c, rows, '/work/apps'))?.id, 'two');
  assert.equal(await latest(c, rows, '/outside'), undefined);
});

test('creation only writes a session, in the requested folder', async () => {
  const { c, writes } = fixture();

  const cwd = '/work/app/src';
  assert.equal(
    (await createSession(c, await draftHere(c, cwd), async () => assert.fail('should reuse project')))?.id,
    'new',
  );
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

test('declining project creation makes no changes', async () => {
  const { c, writes } = fixture();
  await assert.rejects(models(c, await draftHere(c, '/outside')), /no Roam project yet/);
  assert.equal(await createSession(c, await draftHere(c, '/outside'), async () => false), undefined);
  assert.deepEqual(writes, []);
});
test('confirmed project uses folder name and owns the new session', async () => {
  const { c, writes } = fixture();
  await createSession(c, await draftHere(c, '/outside/app'), async () => true);
  assert.deepEqual(writes[0], [
    PI_WORKSPACE,
    { kind: Project.name, name: 'app', input: { folder: '/outside/app' } },
  ]);
  assert.equal((writes[1] as unknown[])[0], 'new');
});
test('a model and thinking level chosen before the first message go into the session it makes', async (t) => {
  const { c, writes } = fixture();
  const draft = await draftHere(c, '/work/app');
  assert.equal(draft.model, 'a/org/id', 'it starts with the project’s model');
  await setModel(c, draft, 'b/org/id');
  await setThinking(c, draft, 'low');
  assert.deepEqual([draft.model, draft.thinking, writes], ['b/org/id', 'low', []]);
  await createSession(c, draft, async () => assert.fail('should reuse project'));
  const [, made] = writes[0] as [string, { input: { model: unknown } }];
  assert.deepEqual(made.input.model, { provider: 'b', model: 'org/id', thinking: 'low' });
});
test('/new uses the active parent and machine, not the launch directory', async () => {
  const { c, writes } = fixture();
  const draft = await draftBeside(c, 'one' as SessionId);
  assert.deepEqual(writes, [], 'nothing is made before the first message');
  await createSession(c, draft, async () => assert.fail('the project is known'));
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
