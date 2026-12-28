import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { stripTerminalSequences } from '@earendil-works/pi-tui';
import { footer } from '../src/tui/footer.ts';

const used = (input: number, output: number, cacheRead: number, cacheWrite: number, cost: number) => ({
  input,
  output,
  cacheRead,
  cacheWrite,
  totalTokens: input + output + cacheRead + cacheWrite,
  cost: { total: cost },
});
const lines = (f: ReturnType<typeof footer>, width = 80) =>
  f.component.render(width).map((row) => stripTerminalSequences(row));

test('Pi’s two lines: where and what, then tokens, cost, context and the model on the right', () => {
  const f = footer(() => 'main');
  f.info({
    folder: join(homedir(), 'code', 'loom'),
    name: 'Fix the footer',
    model: 'claude-opus',
    provider: 'anthropic',
    providers: 2,
    reasoning: true,
    thinking: 'high',
    contextWindow: 200_000,
  });
  f.usage({ total: used(12_300, 4_560, 80_000, 900, 1.2345), last: used(2_000, 500, 30_000, 0, 0.1) });
  const [where, stats, ...rest] = lines(f);
  assert.equal(where.trimEnd(), '~/code/loom (main) • Fix the footer');
  assert.match(
    stats,
    /^↑12k ↓4\.6k R80k W900 CH93\.8% \$1\.234 16\.3%\/200k +\(anthropic\) claude-opus • high$/,
  );
  assert.equal(stats.length, 80, 'the model sits at the right edge');
  assert.deepEqual(rest, []);
});

test('says what it does not know and leaves out what does not apply', () => {
  const f = footer();
  f.info({ folder: '/srv/app', model: 'local-model', providers: 1, reasoning: false, contextWindow: 64_000 });
  f.usage({ total: used(500, 20, 0, 0, 0) });
  let [where, stats] = lines(f);
  assert.equal(where.trimEnd(), '/srv/app');
  assert.match(
    stats,
    /^↑500 ↓20 \?\/64k +local-model$/,
    'no reply since a compaction: the context size is unknown',
  );

  f.usage({ total: used(60_000, 20, 0, 0, 0), last: used(60_000, 20, 0, 0, 0) });
  [where, stats] = lines(f);
  assert.match(stats, /93\.8%\/64k/, 'a new reply is counted without a new session');

  f.info({ folder: '/srv/app', contextWindow: 64_000, autoCompact: true });
  assert.match(lines(f)[1], /\/64k \(auto\)/, 'Roam compacts by itself');

  f.info({ folder: '/srv/app' });
  assert.match(lines(f)[1], /no-model$/);
});

test('a lost connection gets a line of its own, and Roam’s words cannot move the cursor', () => {
  const f = footer(() => 'b\x1b[H');
  f.info({
    folder: '/w',
    name: 'Name\x1b[2J\nmore',
    model: 'm\x1b]0;x\x07',
    status: 'Reconnecting to Roam…',
  });
  const raw = f.component.render(80).join('\n');
  assert.doesNotMatch(raw, /\x1b\[2J|\x1b\]0;|\x1b\[H|Name\n/);
  assert.equal(lines(f)[2].trimEnd(), 'Reconnecting to Roam…');
});
