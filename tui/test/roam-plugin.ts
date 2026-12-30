import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { ProcessTerminal, stripTerminalSequences } from '@earendil-works/pi-tui';
import { findRoam } from '../src/roam/install.ts';
import { findModulesOf } from '../src/roam/modules.ts';

// Before the home folder changes, where the Mac app keeps it.
const roam = findRoam();
findModulesOf(roam);
const windows = process.platform === 'win32';
// The native one also spells out a short Windows name such as RUNNER~1, as Roam does.
const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'loom-plugin-')));
process.env.HOME = process.env.USERPROFILE = home;
process.env.PI_CODING_AGENT_DIR = join(home, 'agent');
delete process.env.HERDR_ENV;

const files: Record<string, string> = {
  'plugin.json': JSON.stringify({
    name: 'acme.polls',
    title: 'Polls',
    version: '1.0.0',
    description: 'Asks a question.',
  }),
  'README.md': '# Polls\n\nAsks a question.\n',
  'contract.ts': `
    import { method, obj, plugin, Server, str } from '@earendil-works/pi-roam/v1';
    export const Polls = plugin('acme.polls').remote('polls', {
      version: 1, params: {}, hostAddress: () => Server(), admission: obj({}),
      methods: { ask: method(obj({ about: str() }), obj({ question: str() })) },
    });`,
  'server.ts': `
    import { allow, constant, defineFacet, deny } from '@earendil-works/pi-roam/v1';
    import { Polls } from './contract.ts';
    export default defineFacet((host) => {
      host.serve(Polls, () => ({ ask: async ({ about }) => ({ question: 'The server asks: ' + about + '?' }) }),
        { admit: (_params, who) => constant(who.kind === 'person' ? allow({}) : deny('people only')) });
    });`,
  'tui.ts': `
    import { Polls } from './contract.ts';
    export default function (pi) {
      pi.registerCommand('poll', { description: 'Ask everyone', async handler(about, ctx) {
        const polls = await ctx.roam.host.get(Polls, {}, ctx.roam.context);
        try {
          const { question } = await polls.ask({ about }, ctx.roam.context);
          ctx.ui.setWidget('poll', [question]);
        } finally { polls.release(); }
      } });
    }`,
};

test('a plugin of a real Pi Roam adds a command that asks its own server', { timeout: 90000 }, async (t) => {
  const { redeem } = await import('../src/roam/auth.ts');
  const { connect } = await import('../src/roam/connection.ts');
  const { run } = await import('../src/app.ts');
  mkdirSync(process.env.PI_CODING_AGENT_DIR!, { recursive: true });
  writeFileSync(
    join(process.env.PI_CODING_AGENT_DIR!, 'settings.json'),
    JSON.stringify({ tuiMode: 'regular' }),
  );
  const folder = join(home, 'server', 'plugins', 'polls');
  mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  assert.ok(roam);
  const server = (...args: string[]) =>
    execFileSync(
      roam.node,
      [join(roam.pkg, 'dist/pi-roam.js'), args[0], '--dir', join(home, 'server'), ...args.slice(1)],
      {
        env: {
          ...(windows && process.env),
          HOME: home,
          USERPROFILE: home,
          LOCALAPPDATA: join(home, 'AppData', 'Local'),
          PATH: process.env.PATH,
          TMPDIR: home,
        },
        encoding: 'utf8',
        timeout: 45000,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
  const link = server('start', '--port', '0').match(
    /http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+/,
  )?.[0];
  t.after(() => {
    server('stop');
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  assert.ok(link);
  const { origin } = new URL(link);
  const token = await redeem(link, origin);

  let key!: (input: string) => void;
  let frames = '';
  t.mock.method(ProcessTerminal.prototype, 'start', (input: typeof key) => (key = input));
  t.mock.method(
    ProcessTerminal.prototype,
    'write',
    (text: string) => void (frames += stripTerminalSequences(text)),
  );
  for (const name of ['stop', 'hideCursor', 'showCursor', 'setTitle', 'drainInput'] as const)
    t.mock.method(ProcessTerminal.prototype, name, () => {});
  t.mock.method(process, 'exit', (() => {}) as never);
  const reach = {
    discover: async () => origin,
    connect: (at: string, lost: () => void) => connect(at, token, lost),
  };
  await run(origin, { prompt: '' }, reach, async () => undefined);
  const send = async (text: string) => {
    key('\x15');
    key(`\x1b[200~${text}\x1b[201~`);
    key('\r');
    await delay(100);
  };
  t.after(() => send('/quit'));
  for (let i = 0; i < 100 && !frames.includes('The server asks: lunch?'); i++) await send('/poll lunch');
  assert.match(frames, /The server asks: lunch\?/);
});
