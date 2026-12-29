import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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
import { ControlPlugins } from '@earendil-works/pi-roam/v1/control';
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
import { type Roam } from '../src/link.ts';
import { press } from './panel.ts';

export const home = mkdtempSync(join(tmpdir(), 'loom-app-'));
process.env.HOME = home;
process.env.PI_CODING_AGENT_DIR = home;
// These tests may run in herdr themselves.
delete process.env.HERDR_ENV;
writeFileSync(
  join(home, 'settings.json'),
  JSON.stringify({ tuiMode: 'regular', doubleEscapeAction: 'none' }),
);
test.after(() => rmSync(home, { recursive: true, force: true }));

export const here = realpathSync(process.cwd());
type Made = {
  id: string;
  name: string;
  busy: boolean;
  said: string[];
  /** The summary of what was said. */
  summary?: string;
  /** The tool its agent ran last. */
  tool?: string;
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
    fail: (error: unknown) => listeners.forEach((tell) => tell({ kind: 'failed', error })),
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
export class FakeRoam implements Roam {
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
  /** The plugins its owner sees. Nothing for someone who does not own it. */
  plugins: object[] | undefined;
  /** What plugins serve, by the names of their contracts. */
  objects: Record<string, object> = {};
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
  /** What a session starts with. */
  model: { provider: string; model: string; thinking: string } | null = {
    provider: 'a',
    model: 'opus',
    thinking: 'off',
  };
  /** Whether the conversations are closed to this person now. */
  gone = false;
  /** Why no folder is found. */
  noFolder?: string;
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
    const session0 = this.sessions.find((each) => each.id === session)!;
    const { tool } = session0;
    const ran = tool
      ? [
          {
            id: 1000,
            kind: 'pi.message',
            data: {},
            model: [
              {
                role: 'assistant',
                stopReason: 'toolUse',
                timestamp: 0,
                content: [{ type: 'toolCall', id: 'c1', name: tool, arguments: { command: 'x' } }],
              },
              {
                role: 'toolResult',
                toolCallId: 'c1',
                toolName: tool,
                content: [{ type: 'text', text: 'out' }],
                isError: false,
                timestamp: 0,
              },
            ],
          },
        ]
      : [];
    const entries = () => [
      ...said.said.map((content, i) => ({
        id: i + 1,
        kind: INPUT_ENTRY,
        data: { author: { kind: 'person', person: 'me', name: 'Me' } },
        model: [{ role: 'user', content, timestamp: 0 }],
      })),
      ...ran,
      ...(session0.summary
        ? [
            {
              id: 2000,
              kind: 'pi.compaction',
              data: {},
              model: [{ role: 'user', content: `<summary>\n${session0.summary}\n</summary>` }],
            },
          ]
        : []),
    ];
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
      const { model } = this;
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
        if (this.gone) throw Error('no access to this session');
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
          folder: async ({ path }: { path: string }) => {
            if (this.noFolder) throw Error(this.noFolder);
            return path;
          },
          info: async () => {
            throw Error('no such file');
          },
          search: async () => {
            throw Error('disconnected');
          },
        });
      if (type === ControlPlugins && this.plugins)
        return answer({ plugins: cell(() => ({ rows: this.plugins!, moreAfter: false })) });
      if (this.objects[type.name]) return answer(this.objects[type.name]);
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

export async function start(
  t: TestContext,
  roam: FakeRoam,
  opts: Partial<Parameters<typeof run>[1]> = {},
  check: Parameters<typeof run>[3] = async () => undefined,
) {
  let key!: (data: string) => void;
  let screen!: TuiMainScreen;
  t.mock.method(ProcessTerminal.prototype, 'start', (input: typeof key) => (key = input));
  for (const name of [
    'write',
    'hideCursor',
    'showCursor',
    'setTitle',
    'stop',
    'setProgress',
    'drainInput',
  ] as const)
    t.mock.method(ProcessTerminal.prototype, name, () => {});
  t.mock.method(TuiMainScreen.prototype, 'requestRender', function (this: TuiMainScreen) {
    screen ??= this;
  });
  // Pi ends the process when it is told to quit.
  const exit = t.mock.method(process, 'exit', (() => {}) as never);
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
    // Clears all of the editor, where Ctrl+U clears a line.
    key(press.ctrlC);
    await enter('/quit');
    for (let i = 0; i < 50 && !exit.mock.callCount(); i++) await delay(10);
    assert.ok(exit.mock.callCount(), `it does not end:\n${read()}`);
  });
  await running;
  await delay(20);
  return { key, read, see, type, enter, exit };
}
/** A wait the test ends itself. */
export function gate() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { promise, open: resolve };
}
