import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { stripTerminalSequences, visibleWidth } from '@earendil-works/pi-tui';
import { report, Subagents } from '../src/panels/subagents.ts';
import type { Subagent } from '../src/types.ts';
import { press } from './panel.ts';

const down = '\x1b[B';
const usage = {
  input: 9000,
  output: 100,
  cacheRead: 5,
  cacheWrite: 4000,
  totalTokens: 0,
  cost: { total: 0 },
};
const agent = (id: string, more: Partial<Subagent> = {}): Subagent => ({
  conversation: id as never,
  name: `agent-${id}`,
  task: `Task ${id}\nwith details`,
  state: 'running',
  startedAt: Date.now() - 41_000,
  rounds: 3,
  step: { kind: 'tools', names: ['edit', 'edit', 'bash'] },
  usage,
  ...more,
});
function setup(t: TestContext) {
  const calls: unknown[] = [];
  const view = new Subagents({
    open: (conversation) => calls.push(['open', conversation]),
    stop: ({ name }) => calls.push(['stop', name]),
    requestRender() {},
  });
  t.after(() => view.close());
  const read = (part: 'tree' | 'list', width = 80) => {
    const rows = view[part].render(width);
    for (const row of rows) assert.ok(visibleWidth(row) <= width, row);
    return rows.map((row) => stripTerminalSequences(row).trimEnd()).join('\n');
  };
  return { view, calls, read };
}

test('above the editor each subagent has its task, rounds, tokens, time and what it is doing', (t) => {
  const { view, read } = setup(t);
  assert.equal(read('tree') + read('list'), '', 'nothing without subagents');
  view.show(
    [
      agent('1'),
      agent('2', { step: { kind: 'thinking' } }),
      agent('3', { state: 'failed', reason: 'no model\nmore', step: undefined, endedAt: Date.now() }),
    ],
    undefined,
  );
  assert.match(
    read('tree'),
    /^● Agents\n├─ \S agent-1  Task 1 · ↻3 · 13\.1k token · 41s\n│ {4}⎿  editing ×2, running command…\n├─ \S agent-2  Task 2 .*\n│ {4}⎿  thinking…\n└─ ✗ agent-3 · 41s failed: no model$/,
  );
  view.show(
    Array.from({ length: 9 }, (_, i) => agent(String(i))),
    undefined,
  );
  assert.equal(read('tree').split('\n').length, 12);
  assert.match(read('tree'), /\+4 more$/);
});

test('the list below opens and stops them with the keys of an empty editor', (t) => {
  const { view, calls, read } = setup(t);
  const key = (data: string, empty = true) => view.handleKey(data, empty);
  assert.equal(key(down), false, 'without subagents the keys are the editor’s');
  view.show([agent('1'), agent('2')], undefined);
  assert.match(read('list'), /← or ↓ for agents\n\n {2}● main\n {2}○ agent-1  Task 1 +41s · ↓ 13\.1k tokens/);
  assert.equal(key(down, false), false, 'a draft keeps its keys');

  assert.equal(key(down), true);
  assert.match(read('list'), /❯ ● main/);
  key(down);
  key(down);
  key(down);
  assert.match(read('list'), /❯ ○ agent-2/);
  view.show([agent('2')], undefined);
  assert.match(read('list'), /❯ ○ agent-2/, 'the cursor stays on its subagent');
  key('x');
  assert.match(read('list'), /x again to stop it/);
  assert.deepEqual(calls, []);
  key('x');
  key(press.enter);
  assert.deepEqual(calls, [
    ['stop', 'agent-2'],
    ['open', '2'],
  ]);

  view.show([agent('1'), agent('2')], '2' as never);
  assert.match(read('list'), /esc back to main[^]*○ main[^]*● agent-2/);
  assert.equal(key(press.escape, false), false);
  assert.equal(key(press.escape), true);
  assert.deepEqual(calls.at(-1), ['open', undefined]);
  key(down);
  assert.equal(key('h'), false, 'typing goes on in the editor');
  assert.doesNotMatch(read('list'), /❯/);
});

test('one that ended goes after a moment, unless it is on screen', (t) => {
  const { view, read } = setup(t);
  const old = agent('1', { state: 'answered', endedAt: Date.now() - 10_000 });
  view.show([old], undefined);
  assert.equal(read('tree') + read('list'), '');
  view.show([old], '1' as never);
  assert.match(read('list'), /● agent-1/);
  view.show([{ ...old, endedAt: undefined, usage: undefined }], undefined);
  assert.equal(read('tree') + read('list'), '', 'nor is one that was never seen running');
  view.show([{ ...old, endedAt: Date.now() }], undefined);
  assert.match(read('tree'), /^○ Agents\n└─ ✓ agent-1/);
});

test('a click opens the row under it', (t) => {
  const { view, calls, read } = setup(t);
  view.show([agent('1')], undefined);
  const y = read('list')
    .split('\n')
    .findIndex((row) => row.includes('agent-1'));
  const at = (type: string, y: number) => view.list.handleMouse({ type, button: 'left', y } as never);
  assert.deepEqual(at('press', y), { handled: true });
  at('click', y);
  assert.deepEqual(calls, [['open', '1']]);
  assert.equal(at('click', 0), undefined);
});

test('a report shows who sent it and how it went, whole on request', () => {
  const plain = (whole: boolean) =>
    stripTerminalSequences(report('scout', 'answered', 'Found it.\nHere\x1b[2J', whole));
  assert.equal(plain(false), '✓ scout answered\n ⎿  Found it.\n    … 1 more');
  assert.match(plain(true), /Found it\.\n {4}Here/);
  assert.doesNotMatch(report('scout', 'failed', 'a\x1b[2J', true), /\x1b\[2J/);
});
