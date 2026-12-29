import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  ArchivedList,
  BACKGROUND_CONTEXT,
  type Contract,
  PI_WORKSPACE,
  RolePlaces,
  ThingsList,
  Workspace,
} from '@earendil-works/pi-roam/v1';
import { Project } from '@earendil-works/pi-roam/v1/coding';
import { ThisDevice } from '@earendil-works/pi-roam/v1/environments';
import { INPUT_ENTRY } from '@earendil-works/pi-roam/v1/harness';
import { SessionModels } from '@earendil-works/pi-roam/v1/providers';
import {
  AgentConversation,
  AgentKind,
  SessionDefaultsKind,
  SessionSpend,
  SessionWorkspace,
} from '@earendil-works/pi-roam/v1/sessions';
import { ProcessTerminal, stripTerminalSequences, TuiMainScreen } from '@earendil-works/pi-tui';
import { AutocompactKind } from '../src/roam/autocompact-kind.ts';
import { run } from '../src/app.ts';
import { commands } from '../src/commands.ts';
import { Current, type Roam } from '../src/current.ts';
import { press } from './panel.ts';

const home = mkdtempSync(join(tmpdir(), 'loom-app-'));
process.env.HOME = home;
process.env.PI_CODING_AGENT_DIR = home;
// These tests may run in herdr themselves.
delete process.env.HERDR_ENV;
writeFileSync(
  join(home, 'settings.json'),
  JSON.stringify({ tuiMode: 'regular', doubleEscapeAction: 'none' }),
);
test.after(() => rmSync(home, { recursive: true, force: true }));

const here = realpathSync(process.cwd());
type Made = {
  id: string;
  name: string;
  busy: boolean;
  said: string[];
  compaction?: unknown;
  archived?: boolean;
  /** Nothing means the project. */
  parent?: string;
  /** What Roam tells of the main conversation's run, once something asked. */
  runs?: ReturnType<typeof cell>;
  subagents: { conversation: string; name: string; busy: boolean; said: string[] }[];
};

type MakeInput = { kind: string; name: string; input: { folder?: string } };

/** A value whose followers hear of changes. */
function cell<T>(read: () => T) {
  const listeners = new Set<(call: unknown) => void>();
  return {
    changed: () => listeners.forEach((tell) => tell({ kind: 'value', value: read() })),
    watch: async () => {
      let stop!: () => void;
      const closed = new Promise<object>((resolve) => (stop = () => resolve({})));
      let mine: ((call: unknown) => void) | undefined;
      return {
        get value() {
          return read();
        },
        start(listener: (call: unknown) => void) {
          listeners.add((mine = listener));
        },
        async stop() {
          if (mine) listeners.delete(mine);
          stop();
        },
        closed,
      };
    },
    get value() {
      return read();
    },
  };
}

const folderList = (workspace: string) =>
  workspace === 'project' ? 'Loom · Project folders' : 'Loom · Session folders';

/** Roam in memory: one project in this folder, whose sessions live here. The second adapter of `Roam`. */
class FakeRoam implements Roam {
  sessions: Made[] = [];
  submitted: { to: string; parts: unknown[]; requestId: string }[] = [];
  #agents = new Map<Made, ReturnType<typeof cell>>();
  /** Tells who follows a session's subagents that they changed. */
  subagentsChanged = (session: Made) => this.#subagentsOf(session).changed();
  #subagentsOf(session: Made) {
    const rows = () =>
      session.subagents.map(({ conversation, name, busy }) => ({
        conversation,
        name,
        run: busy
          ? { kind: 'busy', work: { startedAt: Date.now(), rounds: 2, step: { kind: 'thinking' } } }
          : { kind: 'idle' },
        lastActivityAt: 1,
        forked: false,
      }));
    if (!this.#agents.has(session))
      this.#agents.set(
        session,
        cell(() => ({ rows: rows() })),
      );
    return this.#agents.get(session)!;
  }
  folders = new Map<string, string>();
  /** The places whose folders this person may only read. */
  readOnly = new Set<string>();
  /** What the session has cost: its main conversation and one subagent. */
  spend = cell(() => ({
    main: '1',
    conversations: [
      { conversation: '1', name: '', costs: { total: 1 } },
      { conversation: '2', name: 'scout', costs: { total: 2.5 } },
    ],
  }));
  connects = 0;
  /** The auto-compact budget. Nothing while Roam lacks the plugin. */
  budget: { tokens: number | null } | undefined;
  /** The machine its sessions work on. This one is `mac`. */
  machine = 'mac';
  /** The projects, and what their sessions work in. */
  projects: Record<string, { name: string; folder: string }> = { project: { name: 'loom', folder: here } };
  /** What a call waits for before it answers. By default nothing. */
  hold: (what: string, id?: string) => Promise<void> = async () => {};
  #lost: (() => void) | undefined;
  #views = new Map<string, ReturnType<typeof cell>>();

  discover = async (_signal: AbortSignal) => 'http://roam';
  drop() {
    this.#lost?.();
    this.#lost = undefined;
  }
  add(id: string, name = id, busy = false) {
    const made: Made = { id, name, busy, said: [], subagents: [] };
    this.sessions.push(made);
    return made;
  }
  /** A session's main conversation, or a subagent's. */
  conversation(id: string, key = '1') {
    const session = this.sessions.find((each) => each.id === id)!;
    return session.subagents.find(({ conversation }) => conversation === key) ?? session;
  }
  view(session: string, key = '1') {
    const id = `${session}:${key}`;
    const said = this.conversation(session, key);
    const entries = () =>
      said.said.map((content, i) => ({
        id: i + 1,
        kind: INPUT_ENTRY,
        data: { author: { kind: 'person', person: 'me', name: 'Me' } },
        model: [{ role: 'user', content, timestamp: 0 }],
      }));
    if (!this.#views.has(id))
      this.#views.set(
        id,
        cell(() => ({ entries: entries(), docs: { 'pi.live': said.busy ? { run: {} } : {} } })),
      );
    return this.#views.get(id)!;
  }

  async connect(_origin: string, lost: () => void) {
    this.connects++;
    this.#lost = lost;
    let open = true;
    const answer = <T extends object>(object: T) => ({ ...object, release() {} });
    const list = (rows: unknown[]) => ({ list: cell(() => ({ rows, moreAfter: false })) });
    const call = async (what: string, id?: string) => {
      await this.hold(what, id);
      if (!open) throw Error('disconnected');
    };
    const live = () => this.sessions.filter((each) => !each.archived);
    const get = async (type: Contract, p: Record<string, string>): Promise<object> => {
      if (!open) throw Error('disconnected');
      if (type === RolePlaces) {
        if (p.kind === Project.name) {
          const rows = Object.entries(this.projects);
          return answer(list(rows.map(([workspace, { name }]) => ({ workspace, name }))));
        }
        await call('list');
        return answer(
          list(
            live().map(({ id, name, parent = 'project' }, i) => ({
              workspace: id,
              name,
              path: [{ workspace: parent, name: this.projects[parent]?.name ?? 'Root' }, { workspace: id }],
              activity: { touchedAt: i },
            })),
          ),
        );
      }
      if (type === ThingsList) {
        if (p.kind === AutocompactKind.name)
          return answer(list(this.budget ? [{ thing: 'budget', letIn: true }] : []));
        if (p.kind === ThisDevice.name) return answer(list([{ thing: 'mac', letIn: true }]));
        if (p.kind === AgentKind.name || p.kind === SessionDefaultsKind.name)
          return answer(list([{ thing: 'thing', letIn: true }]));
        if (/skills|templates/.test(p.kind)) return answer(list([{ thing: 'switches', letIn: true }]));
        const text = this.folders.get(p.workspace);
        return answer(
          list(text === undefined ? [] : [{ thing: 'folders', name: folderList(p.workspace), letIn: true }]),
        );
      }
      const location = { machine: this.machine, folder: here };
      const model = { provider: 'a', model: 'opus', thinking: 'off' };
      if (type === SessionDefaultsKind.contract) {
        const { folder } = this.projects[p.workspace] ?? {};
        const choice = folder ? { kind: 'folder', location: { machine: 'mac', folder } } : null;
        return answer({ defaults: cell(() => ({ model, location: choice })) });
      }
      if (type === ArchivedList)
        return answer({
          ...list(
            this.sessions
              .filter((each) => each.archived)
              .map(({ id, name }) => ({
                workspace: id,
                kind: SessionWorkspace.name,
                name,
                parent: 'project',
                archivedAt: 1,
              })),
          ),
          more: async () => null,
        });
      if (type === Workspace)
        return answer({
          info: cell(() => ({
            workspace: p.workspace || 'global',
            parent: this.projects[p.workspace]
              ? 'global'
              : (this.sessions.find(({ id }) => id === p.workspace)?.parent ?? 'project'),
            name: 'loom',
          })),
          makeWorkspace: async ({ kind, name, input }: MakeInput) => {
            if (kind === Project.name) {
              this.projects.made = { name, folder: input.folder! };
              return { workspace: 'made' };
            }
            const made = this.add(`made${this.sessions.length + 1}`, 'New session');
            made.parent = p.workspace;
            return { workspace: made.id };
          },
          moveWorkspace: async ({ workspace, to }: { workspace: string; to: string }) => {
            assert.equal(p.workspace, PI_WORKSPACE);
            this.sessions.find(({ id }) => id === workspace)!.parent = to;
          },
          ...(!this.readOnly.has(p.workspace) && {
            makeThing: async ({ name, input }: { name: string; input: { text: string } }) => {
              await call('folders', p.workspace);
              assert.equal(name, folderList(p.workspace));
              this.folders.set(p.workspace, input.text);
            },
          }),
          setName: async ({ name }: { name: string }) => {
            this.sessions.find(({ id }) => id === p.workspace)!.name = name;
          },
          archiveWorkspace: async (change: { workspace: string; archived: boolean }) => {
            await call('archive', change.workspace);
            this.sessions.find(({ id }) => id === change.workspace)!.archived = change.archived;
          },
        });
      if (type === AgentKind.contract) {
        await call('detail', p.workspace);
        const session = this.sessions.find((each) => each.id === p.workspace)!;
        return answer({
          main: cell(() => '1'),
          model: cell(() => model),
          location: cell(() => location),
          settings: cell(() => ({ rows: [{ conversation: '1', compaction: session.compaction }] })),
          subagents: this.#subagentsOf(session),
          conversations: (session.runs ??= cell(() => ({
            rows: [{ conversation: '1', run: { kind: session.busy ? 'busy' : 'idle' } }],
          }))),
          setCompaction: async ({ compaction }: { compaction: unknown }) => {
            session.compaction = compaction;
          },
        });
      }
      if (type === AutocompactKind.contract)
        return answer({
          tokens: cell(() => this.budget!.tokens),
          set: async (budget: { tokens: number | null }) => void (this.budget = budget),
        });
      if (type === SessionModels) return answer({ complete: cell(() => true), providers: cell(() => ['a']) });
      if (type === SessionSpend) return answer({ spend: this.spend });
      if (type.name === 'pi.providers.model-provider-models')
        return answer({
          providerName: cell(() => 'Anthropic'),
          models: cell(() => ({
            rows: [
              { model: 'opus', name: 'Opus', thinkingLevels: ['off', 'low', 'high'], contextWindow: 1000 },
            ],
          })),
        });
      if (type === AgentConversation) {
        const to = p.conversation === '1' ? p.session : `${p.session}:${p.conversation}`;
        const said = this.conversation(p.session, p.conversation);
        return answer({
          view: this.view(p.session, p.conversation),
          entries: async () => ({ items: [], more: false }),
          compact: async () => {},
          withdraw: async () => 'gone',
          abort: async () => {
            await call('abort', to);
            said.busy = false;
          },
          returned: cell(() => [{ item: 1, said: 'queued words' }]),
          take: async () => true,
          submit: async ({ parts, requestId }: { parts: unknown[]; requestId: string }) => {
            this.submitted.push({ to, parts, requestId });
            await call('submit', p.session);
          },
        });
      }
      if (type.name === 'pi.prompt.skills-list') {
        await call('skills', p.workspace);
        const skills = [{ name: 'blueprint', description: 'Draw', source: 'user' }];
        return answer({ looked: cell(() => ({ kind: 'found', skills, skipped: [] })) });
      }
      if (type.name === 'pi.prompt.templates-list')
        return answer({ looked: cell(() => ({ kind: 'found', templates: [] })) });
      if (/skills|templates/i.test(type.name))
        return answer({ user: cell(() => true), project: cell(() => true) });
      if (/instructions/i.test(type.name))
        return answer({
          text: cell(() => this.folders.get(p.workspace) ?? ''),
          ...(!this.readOnly.has(p.workspace) && {
            set: async ({ text }: { text: string }) => void this.folders.set(p.workspace, text),
          }),
        });
      if (/files/i.test(type.name))
        return answer({
          home: cell(() => ({ kind: 'found', home: '/home/me', scratch: '/scratch' })),
          folder: async ({ path }: { path: string }) => path,
          info: async () => {
            throw Error('no such file');
          },
          search: async () => {
            throw Error('disconnected');
          },
        });
      throw Error('The fake Roam has no ' + type.name);
    };
    return {
      host: { get },
      ctx: BACKGROUND_CONTEXT,
      name: 'Me',
      person: 'me',
      close: () => (open = false),
    } as never;
  }
}

async function start(
  t: TestContext,
  roam: FakeRoam,
  opts: Partial<Parameters<typeof run>[1]> = {},
  check: Parameters<typeof run>[3] = async () => undefined,
) {
  let key!: (data: string) => void;
  let screen!: TuiMainScreen;
  t.mock.method(ProcessTerminal.prototype, 'start', (input: typeof key) => (key = input));
  for (const name of ['write', 'hideCursor', 'showCursor', 'setTitle', 'stop', 'setProgress'] as const)
    t.mock.method(ProcessTerminal.prototype, name, () => {});
  t.mock.method(TuiMainScreen.prototype, 'requestRender', function (this: TuiMainScreen) {
    screen ??= this;
  });
  const running = run('http://roam', { prompt: '', ...opts }, roam, check);
  const read = () => screen.render(140).map(stripTerminalSequences).join('\n');
  const see = async (what: RegExp) => {
    for (let i = 0; i < 300 && !what.test(read()); i++) await delay(10);
    assert.match(read(), what);
  };
  const type = async (text: string) => {
    for (const char of text) key(char);
    await delay(5);
  };
  /** Pastes a line, which opens no suggestions, and sends it. */
  const enter = async (text: string) => {
    key(press.ctrlU);
    key(`\x1b[200~${text}\x1b[201~`);
    key(press.enter);
    await delay(20);
  };
  t.after(async () => {
    roam.hold = async () => {};
    for (let i = 0; i < 5; i++) key(press.escape);
    await enter('/quit');
  });
  await running;
  await delay(20);
  return { key, read, see, type, enter };
}
/** A wait the test ends itself. */
function gate() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { promise, open: resolve };
}

test('every command says what it needs: on a draft, with a session and without Roam', async (t) => {
  const roam = new FakeRoam();
  const { enter, see, read, key } = await start(t, roam);
  for (const { name, needs } of commands) {
    if (needs !== 'session') continue;
    await enter('/' + name);
    assert.match(read(), /No session yet/, `/${name} on a draft`);
  }
  assert.equal(roam.sessions.length, 0, 'looking around makes nothing');
  await enter('/nonsense');
  await see(/Unknown command · \/help/);
  await enter('/archive now');
  await see(/\/archive takes nothing after it/);
  await enter('/help');
  for (const { name, description } of commands)
    if (description) assert.ok(read().includes('/' + name), `/help lists /${name}`);
  roam.discover = () => new Promise(() => {});
  roam.drop();
  await see(/Reconnecting to Roam/);
  for (const { name, needs } of commands) {
    if (!needs) continue;
    await enter('/' + name);
    assert.match(read(), /Please wait for the connection/, `/${name} without Roam`);
  }
  key(press.ctrlU);
  await enter('/status');
  await see(/No session yet/);
});

test('/autocompact shows, sets and clears the budget', async (t) => {
  const roam = new FakeRoam();
  const { enter, see } = await start(t, roam);
  await enter('/autocompact 400k');
  await see(/needs Loom’s Auto-compact budget/);
  roam.budget = { tokens: null };
  await enter('/autocompact');
  await see(/when the context is almost full/);
  await enter('/autocompact 400k');
  await see(/Every session compacts at 400,000 tokens/);
  assert.deepEqual(roam.budget, { tokens: 400_000 });
  await enter('/autocompact 5k');
  await see(/from 100k to 10m/);
  await enter('/autocompact default');
  await see(/when the context is almost full/);
  assert.deepEqual(roam.budget, { tokens: null });
});

test('a dropped connection comes back to the same draft, with its skills', async (t) => {
  const roam = new FakeRoam();
  const loading = gate();
  roam.hold = async (what) => (what === 'skills' ? loading.promise : undefined);
  const { enter, see, read } = await start(t, roam);
  roam.drop();
  await see(/Reconnecting to Roam/);
  roam.hold = async () => {};
  loading.open();
  for (let i = 0; i < 200 && roam.connects < 2; i++) await delay(10);
  await delay(50);
  await enter('/skill:blueprint this');
  await delay(100);
  assert.equal(roam.submitted.length, 1, 'the skill is known again\n' + read());
});

test('quitting while Loom looks for Roam gives up the search', async (t) => {
  const roam = new FakeRoam();
  const { enter, see } = await start(t, roam);
  let search: AbortSignal | undefined;
  roam.discover = (signal) => {
    search = signal;
    return new Promise(() => {});
  };
  roam.drop();
  await see(/Reconnecting to Roam/);
  for (let i = 0; i < 200 && !search; i++) await delay(10);
  await enter('/quit');
  assert.equal(search?.aborted, true);
  assert.equal(roam.connects, 1);
});

test('folders and settings chosen before the first message survive a connection lost while it is sent', async (t) => {
  const roam = new FakeRoam();
  const { enter, see, key } = await start(t, roam);
  await enter('/add-dir /work/backend');
  await see(/Add \/work\/backend for/);
  key(press.enter);
  await see(/Added \/work\/backend · This session/);
  roam.hold = async (what) => {
    if (what === 'folders') roam.drop();
  };
  await enter('hello');
  roam.hold = async () => {};
  for (let i = 0; i < 300 && !roam.folders.size; i++) await delay(10);
  await delay(50);
  assert.match(roam.folders.get('made1') ?? '', /\/work\/backend/);
  await enter('hello');
  assert.equal(roam.sessions.length, 1, 'the second try uses the session the first one made');
  assert.deepEqual(
    roam.submitted.map(({ to }) => to),
    ['made1'],
  );
});

test('/add-dir asks whether a folder is for the session or its whole project', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1');
  const { enter, see, key } = await start(t, roam, { session: 's1' });
  const kept = (place: string) => roam.folders.get(place)?.split('\n')[1];
  await enter('/add-dir /work/api');
  await see(/Add \/work\/api for[^]*This session[^]*Every session in loom/);
  key(press.escape);
  await delay(20);
  assert.equal(roam.folders.size, 0, 'Escape adds nothing');

  await enter('/add-dir /work/api');
  await see(/Add \/work\/api for/);
  key(press.enter);
  await see(/Added \/work\/api · This session/);
  assert.equal(kept('s1'), '["/work/api"]');
  assert.equal(kept('project'), undefined);

  await enter('/add-dir /work/api');
  await see(/This session \(already added\)/);
  key(press.down);
  key(press.enter);
  await see(/Added \/work\/api · Every session in loom/);
  assert.equal(kept('project'), '["/work/api"]');
  assert.equal(kept('s1'), undefined, 'it moved to the project');
  await enter('/add-dir /work/api');
  await see(/Already in context: \/work\/api/);

  await enter('/add-dir /work/web');
  await see(/Add \/work\/web for/);
  key(press.enter);
  await see(/Added \/work\/web · This session/);
  await enter('/dirs');
  await see(/This session: \/work\/web · Every session in loom: \/work\/api/);
  await enter('/rm-dir api');
  await see(/Removed \/work\/api · Every session in loom/);
  assert.equal(kept('project'), undefined);
  assert.equal(kept('s1'), '["/work/web"]');
});

test('a new session can add a folder for its whole project before its first message', async (t) => {
  const roam = new FakeRoam();
  const { enter, see, key } = await start(t, roam);
  await enter('/add-dir /work/api');
  await see(/Add \/work\/api for/);
  key(press.down);
  key(press.enter);
  await see(/Added \/work\/api · Every session in loom/);
  assert.match(roam.folders.get('project') ?? '', /\/work\/api/);
  assert.equal(roam.sessions.length, 0);
});

test('/add-dir does not ask in a project whose folders you may not change', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1');
  roam.readOnly.add('project');
  const { enter, see } = await start(t, roam, { session: 's1' });
  await enter('/add-dir /work/api');
  await see(/Added \/work\/api · This session/);
  assert.match(roam.folders.get('s1') ?? '', /\/work\/api/);
});

test('a retry while the reconnect finishes a new session joins it', async (t) => {
  const roam = new FakeRoam();
  const { enter, see, key } = await start(t, roam);
  await enter('/add-dir /work/backend');
  await see(/Add \/work\/backend for/);
  key(press.enter);
  await see(/Added \/work\/backend · This session/);
  let drops = 1;
  let saves = 0;
  const saving = gate();
  roam.hold = async (what) => {
    if (what !== 'folders') return;
    if (drops-- > 0) return roam.drop();
    saves++;
    await saving.promise;
  };
  await enter('hello');
  for (let i = 0; i < 300 && !saves; i++) await delay(10);
  await enter('hello');
  saving.open();
  await delay(100);
  assert.equal(saves, 1, 'its folders are written once');
  assert.deepEqual(
    roam.submitted.map(({ to }) => to),
    ['made1'],
  );
});

test('Archive anyway archives, also when the run ends and names the session meanwhile', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('s1', 'New session', true);
  const { enter, see, key } = await start(t, roam, { session: 's1' });
  await enter('/archive');
  await see(/Archive anyway/);
  session.busy = false;
  session.name = 'Named by Roam';
  roam.view('s1').changed();
  await delay(30);
  key(press.enter);
  await see(/Archived “Named by Roam”/);
  assert.equal(session.archived, true);
  await enter('/restore');
  await see(/Enter restores one[\s\S]*Named by Roam/);
  key(press.ctrlR);
  await see(/Rename Session/);
  key(press.enter);
  await see(/Restore the session first/);
  key(press.enter);
  for (let i = 0; i < 100 && session.archived; i++) await delay(10);
  assert.equal(session.archived, false);
});

test('a slow archive in the picker cannot close the panel opened after it', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1', 'First');
  roam.add('s2', 'Second');
  const { enter, see, key, read } = await start(t, roam, { session: 's1' });
  const archiving = gate();
  roam.hold = async (what) => (what === 'archive' ? archiving.promise : undefined);
  await enter('/resume');
  await see(/Resume Session/);
  key(press.ctrlD);
  key(press.enter);
  await delay(10);
  key(press.escape);
  await delay(10);
  await enter('/model');
  await see(/Only showing|Showing the models/);
  archiving.open();
  await delay(30);
  assert.match(read(), /Showing the models/);
  key(press.escape);
  await delay(20);
  await enter('still works');
  assert.equal(roam.submitted.length, 1, read());
});

test('what a stop gives back goes to the conversation it was for', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1', 'First', true);
  roam.add('s2', 'Second');
  const { enter, see, key, read } = await start(t, roam, { session: 's1' });
  const stopping = gate();
  roam.hold = async (what) => (what === 'abort' ? stopping.promise : undefined);
  key(press.escape);
  await enter('/resume');
  await see(/Resume Session/);
  await delay(20);
  await enterRow(key, 'Second');
  await see(/loom.*• Second/);
  stopping.open();
  await delay(30);
  assert.doesNotMatch(read(), /queued words/);
  await enter('/resume');
  await see(/Resume Session/);
  await enterRow(key, 'First');
  await see(/queued words/);
});
async function enterRow(key: (data: string) => void, name: string) {
  for (const char of name) key(char);
  await delay(20);
  key(press.enter);
  await delay(30);
}

test('a message Roam took is sent anew when it is said again; one it never confirmed is not', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('s1', 'First');
  const { enter, see } = await start(t, roam, { session: 's1' });
  const reconnected = async (times: number) => {
    for (let i = 0; i < 300 && roam.connects < times; i++) await delay(10);
    await delay(50);
  };
  roam.hold = async (what) => {
    if (what === 'submit') roam.drop();
  };
  await enter('continue');
  await reconnected(2);
  await enter('continue');
  await reconnected(3);
  session.said.push('continue');
  roam.view('s1').changed();
  await see(/continue/);
  roam.hold = async () => {};
  await enter('continue');
  const ids = roam.submitted.map(({ requestId }) => requestId);
  assert.equal(ids.length, 3);
  assert.equal(ids[0], ids[1], 'a retry carries the same id');
  assert.notEqual(ids[1], ids[2], 'the words are on screen, so saying them again is a new message');
});

test('/new works after the session was archived elsewhere', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('s1', 'First');
  const { enter, read } = await start(t, roam, { session: 's1' });
  session.archived = true;
  await enter('/new');
  await delay(30);
  assert.doesNotMatch(read(), /• First|Cannot find/);
  await enter('fresh start');
  assert.deepEqual(
    roam.submitted.map(({ to }) => to),
    ['made2'],
  );
});

test('@ in a session whose files cannot be searched leaves Loom running', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1', 'First');
  roam.machine = 'elsewhere';
  const { type, enter } = await start(t, roam, { session: 's1' });
  await type('@a');
  await delay(300);
  await enter('fine');
  assert.equal(roam.submitted.length, 1);
});

test('a subagent opens in place of the main conversation, hears what is typed, and Escape goes back', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('s1', 'First');
  session.said.push('the main question');
  const { enter, see, key, read } = await start(t, roam, { session: 's1' });
  assert.doesNotMatch(read(), /for agents/);
  session.subagents.push({ conversation: '7', name: 'scout', busy: true, said: ['look around'] });
  roam.subagentsChanged(session);
  await see(/● Agents[^]*scout[^]*thinking…[^]*● main[^]*○ scout/);

  key('\x1b[B');
  key('\x1b[B');
  key(press.enter);
  await see(/look around[^]*● scout/);
  assert.doesNotMatch(read(), /the main question/);
  await enter('also look here');
  assert.deepEqual(
    roam.submitted.map(({ to }) => to),
    ['s1:7'],
  );

  roam.drop();
  for (let i = 0; i < 300 && roam.connects < 2; i++) await delay(10);
  await see(/look around[^]*● scout/);
  await enter('/refresh');
  await see(/look around[^]*● scout/);

  key(press.escape);
  await see(/the main question[^]*● main/);
  assert.equal(session.subagents[0].busy, true, 'going back does not stop it');
  key('\x1b[B');
  key('\x1b[B');
  key('x');
  key('x');
  await see(/Stopped scout/);
  assert.equal(session.subagents[0].busy, false);
  roam.subagentsChanged(session);
  await see(/✓ scout/);

  await enter('/agents');
  await see(/Subagents[^]*scout · answered/);
  key(press.escape);
  await delay(20);
  await enter('/new');
  await delay(30);
  assert.doesNotMatch(read(), /scout/, 'another session has its own');
});

test('the footer and /session count what every agent of the session cost', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1', 'First');
  const { see, enter } = await start(t, roam, { session: 's1' });
  await see(/\$3\.500/);
  await enter('/session');
  await see(/Cost: \$3\.500: scout \$2\.500, main \$1\.000/);
});

test(
  'herdr sees Loom, its session and when the agent works',
  { skip: process.platform === 'win32' },
  async (t) => {
    const bin = join(home, 'herdr');
    const log = join(home, 'herdr.log');
    writeFileSync(log, '');
    writeFileSync(bin, `#!/bin/sh\necho "$@" >> '${log}'\n`, { mode: 0o700 });
    Object.assign(process.env, { HERDR_ENV: '1', HERDR_PANE_ID: 'w1:p1', HERDR_BIN_PATH: bin });
    t.after(() => delete process.env.HERDR_ENV);
    const said = () =>
      readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((each) =>
          each.replace(/^pane (\S+) w1:p1 --source yassimba:loom --agent loom --seq \d+ ?/, '$1 '),
        );
    const told = async (what: string) => {
      for (let i = 0; i < 300 && said().at(-1) !== what; i++) await delay(10);
      assert.equal(said().at(-1), what, said().join('\n'));
    };
    const state = (what: string, id: string) =>
      `report-agent --state ${what} --agent-session-id ${id} -- loom --session ${id}`;

    const roam = new FakeRoam();
    const first = roam.add('s1');
    first.subagents.push({ conversation: '2', name: 'scout', busy: true, said: ['look'] });
    const { enter, key, see } = await start(t, roam, { session: 's1' });
    await told(state('idle', 's1'));
    first.busy = true;
    first.runs!.changed();
    await told(state('working', 's1'));

    // A subagent on screen, or a lost connection, says nothing about the main agent.
    const before = said().length;
    key(press.down);
    key(press.down);
    key(press.enter);
    await see(/look[^]*● scout/);
    roam.drop();
    await see(/Reconnecting to Roam/);
    for (let i = 0; i < 300 && roam.connects < 2; i++) await delay(10);
    await delay(100);
    assert.equal(said().length, before, said().join('\n'));

    first.busy = false;
    first.runs!.changed();
    await told(state('idle', 's1'));
    await enter('/new');
    await told('report-agent --state idle -- loom');
    await enter('/quit');
    await told('release-agent ');
  },
);

test('a folder without a project starts a chat at once, and /project moves it into one', async (t) => {
  const roam = new FakeRoam();
  roam.projects = {};
  const { enter, see, read } = await start(t, roam);
  await see(/No project · \/project makes one/);
  await enter('hello');
  await delay(50);
  assert.deepEqual(
    roam.submitted.map(({ to }) => to),
    ['made1'],
  );
  assert.equal(roam.sessions[0].parent, 'global');
  await enter('/project Mine');
  await see(/In project Mine/);
  assert.deepEqual(roam.projects, { made: { name: 'Mine', folder: here } });
  assert.equal(roam.sessions[0].parent, 'made');
  assert.doesNotMatch(read(), /No project/);
  await enter('/project');
  await see(/Already in project Mine/);
});

test('/project before the first message puts the new session in the project', async (t) => {
  const roam = new FakeRoam();
  roam.projects = {};
  const { enter, see } = await start(t, roam);
  await enter('/project');
  await see(/In project tui/);
  assert.equal(roam.sessions.length, 0);
  await enter('hello');
  await delay(50);
  assert.equal(roam.sessions[0].parent, 'made');
});

test('--scratch leaves the project out, also inside its folder', async (t) => {
  const roam = new FakeRoam();
  const { enter, see } = await start(t, roam, { scratch: true });
  await see(/\/scratch[^]*No project · starts in a new empty folder/);
  await enter('/project');
  await see(/No session yet/);
  await enter('hello');
  await delay(50);
  assert.equal(roam.sessions[0].parent, 'global');
});

test('/exit leaves as /quit does', async (t) => {
  const stopped = t.mock.method(Current.prototype, 'close');
  const { enter } = await start(t, new FakeRoam());
  await enter('/exit');
  assert.equal(stopped.mock.callCount(), 1);
});

test('a newer Loom is told on screen, and stays there after a message and a command', async (t) => {
  const { see, enter } = await start(t, new FakeRoam(), { prompt: 'fix it' }, async () => '3.11.0');
  await enter('/help');
  await see(/Update Available\s+New version 3\.11\.0 is available\. Run loom update\s+Changelog: https:/);
});
