import assert from 'node:assert/strict';
import test from 'node:test';
import type { Outline } from '../src/types.ts';
import { browse } from '../src/tui/panels/tree.ts';
import { panel, press } from './panel.ts';

const at = '2026-01-01T00:00:00.000Z';
const said = (id: string, role: 'user' | 'assistant', text: string): Outline => ({
  type: 'message',
  id,
  timestamp: at,
  message: (role === 'user'
    ? { role, content: text, timestamp: 0 }
    : { role, content: [{ type: 'text', text }], stopReason: 'stop' }) as never,
});
const outline: Outline[] = [
  said('1', 'user', 'first question'),
  said('2', 'assistant', 'first answer'),
  { type: 'compaction', id: '3', timestamp: at, summary: 'what came before', tokensBefore: 42_000 },
  said('4', 'user', 'second question'),
  said('5', 'assistant', 'second answer'),
];

test('Pi’s tree browser shows a Roam conversation as one line and answers the entry chosen', async () => {
  const screen = panel();
  const chosen = browse(outline, 'session a', screen.show, 30);
  const first = screen.read();
  assert.match(
    first,
    /user: first question[\s\S]*assistant: first answer[\s\S]*\[compaction: 42k tokens\][\s\S]*user: second question[\s\S]*assistant: second answer/,
  );
  screen.key(press.ctrlU);
  assert.doesNotMatch(screen.read(), /assistant:|compaction/);
  assert.match(screen.read(), /first question[\s\S]*second question/);
  screen.key(press.up, press.enter);
  assert.deepEqual(await chosen, outline[0]);
  assert.equal(screen.open(), false);

  const cancelled = browse(outline, 'session a', screen.show, 30);
  screen.key(press.escape);
  assert.equal(await cancelled, undefined);
});

test('labels are Pi’s, kept per session for this run', async () => {
  const screen = panel();
  const first = browse(outline, 'session a', screen.show, 30);
  screen.key('L');
  screen.key(...'keep', press.enter);
  assert.match(screen.read(), /\[keep\]/);
  screen.key(press.escape);
  await first;

  const again = browse(outline, 'session a', screen.show, 30);
  assert.match(screen.read(), /\[keep\]/, 'still there when the browser opens again');
  screen.key(press.escape);
  await again;
  const other = browse(outline, 'session b', screen.show, 30);
  assert.doesNotMatch(screen.read(), /\[keep\]/, 'another session has its own');
  screen.key(press.escape);
  await other;
});
