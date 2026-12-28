import assert from 'node:assert/strict';
import test from 'node:test';
import type { Outline } from '../src/types.ts';
import { browse } from '../src/tui/tree.ts';
import { panel } from './panel.ts';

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
  screen.key('\x15'); // Ctrl+U: Pi's own filter key
  assert.doesNotMatch(screen.read(), /assistant:|compaction/);
  assert.match(screen.read(), /first question[\s\S]*second question/);
  screen.key('\x1b[A', '\r');
  assert.deepEqual(await chosen, outline[0]);
  assert.equal(screen.open(), false);

  const cancelled = browse(outline, 'session a', screen.show, 30);
  screen.key('\x1b');
  assert.equal(await cancelled, undefined);
});

test('labels are Pi’s, kept per session for this run', async () => {
  const screen = panel();
  const first = browse(outline, 'session a', screen.show, 30);
  screen.key('L');
  screen.key(...'keep', '\r');
  assert.match(screen.read(), /\[keep\]/);
  screen.key('\x1b');
  await first;

  const again = browse(outline, 'session a', screen.show, 30);
  assert.match(screen.read(), /\[keep\]/, 'still there when the browser opens again');
  screen.key('\x1b');
  await again;
  const other = browse(outline, 'session b', screen.show, 30);
  assert.doesNotMatch(screen.read(), /\[keep\]/, 'another session has its own');
  screen.key('\x1b');
  await other;
});
