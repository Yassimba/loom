import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import { exportSession } from '../src/export.ts';
import { initTheme } from '../src/pi.ts';
import type { Outline } from '../src/types.ts';

initTheme('dark');
const timestamp = '2026-01-02T03:04:05.000Z';
const said = (id: string, message: object): Outline => ({
  type: 'message',
  id,
  timestamp,
  message: { timestamp: 0, ...message } as never,
});
const entries: Outline[] = [
  said('1.0', { role: 'user', content: 'What is this?' }),
  { type: 'compaction', id: '2', timestamp, summary: 'What mattered.', tokensBefore: 900 },
  said('3.0', { role: 'assistant', content: [{ type: 'text', text: 'An answer' }], stopReason: 'stop' }),
];
const session = { id: 'abc', name: 'A name', folder: '/work' };

test('an exported session opens in Pi, and as a page holds the whole conversation', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'loom-export-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));

  const file = await exportSession(entries, session, join(folder, 'chat.jsonl'));
  const opened = SessionManager.open(file);
  assert.equal(opened.getSessionId(), 'abc');
  assert.equal(opened.getSessionName(), 'A name');
  assert.equal(opened.getLeafId(), '3.0');
  const roles = opened.buildSessionContext().messages.map((message) => message.role);
  assert.ok(roles.includes('compactionSummary') && roles.includes('assistant'), String(roles));

  const page = readFileSync(await exportSession(entries, session, join(folder, 'chat.html')), 'utf8');
  const data = page.match(/<script id="session-data"[^>]*>([^<]+)</)?.[1] ?? '';
  const held = JSON.parse(Buffer.from(data, 'base64').toString());
  assert.deepEqual(
    held.entries.map((entry: { type: string }) => entry.type),
    ['session_info', 'message', 'compaction', 'message'],
  );
});
