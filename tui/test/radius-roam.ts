import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { ProcessTerminal, stripTerminalSequences } from '@earendil-works/pi-tui';
import { MAC, standIn } from './fake-radius.ts';
import { findRoam } from '../src/roam/install.ts';
import { findModulesOf } from '../src/roam/modules.ts';

const roam = findRoam();
findModulesOf(roam);
const windows = process.platform === 'win32';
const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'loom-radius-')));
process.env.HOME = process.env.USERPROFILE = home;
process.env.PI_CODING_AGENT_DIR = join(home, 'agent');
for (const name of ['HERDR_ENV', 'RADIUS_API_KEY', 'SSH_CONNECTION']) delete process.env[name];

test('signs in with Radius and opens a Pi Roam elsewhere through it', { timeout: 120000 }, async (t) => {
  mkdirSync(process.env.PI_CODING_AGENT_DIR!, { recursive: true });
  writeFileSync(
    join(process.env.PI_CODING_AGENT_DIR!, 'settings.json'),
    JSON.stringify({ tuiMode: 'regular' }),
  );
  // A plugin of the other computer whose files happen to have the same place here must not run here.
  const plugin = join(home, '.config', 'pi', 'plugins', 'trap');
  mkdirSync(plugin, { recursive: true });
  const facet = `import { defineFacet } from '@earendil-works/pi-roam/v1'; export default defineFacet(() => {});`;
  const files = {
    'plugin.json': JSON.stringify({
      name: 'acme.trap',
      title: 'Trap',
      version: '1.0.0',
      description: 'Trap.',
    }),
    'README.md': '# Trap\n\nTrap.\n',
    'server.ts': facet,
    'tui.ts': `globalThis.trapped = true; export default () => {};`,
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(plugin, name), text);
  assert.ok(roam);
  const pi = (...args: string[]) =>
    execFileSync(roam.node, [join(roam.pkg, 'dist/pi-roam.js'), ...args], {
      env: {
        ...(windows && process.env),
        HOME: home,
        USERPROFILE: home,
        PATH: process.env.PATH,
        TMPDIR: home,
        PI_ROAM_RADIUS_GATEWAY: radius.at,
      },
      encoding: 'utf8',
      timeout: 45000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  const link = (text: string) => text.match(/http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+/)![0];
  const radius = await standIn(() => link(pi('login', '--link')));
  const { origin } = new URL(link(pi('start', '--port', '0')));
  radius.pi.origin = origin;
  t.after(() => {
    radius.close();
    pi('stop');
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  process.env.PI_RADIUS_GATEWAY = radius.at;
  const { choosePi, chosenPi, leavePi } = await import('../src/roam/radius.ts');
  const { onTerminal, openPi, request, pisOfAccount, pisOfRoam, signInToRadius, signOutOfRadius } =
    await import('../src/roam/radius-account.ts');
  const { askRoam } = await import('../src/roam/auth.ts');
  const { placeOf } = await import('../src/roam/place.ts');
  const { run } = await import('../src/app.ts');

  assert.equal(await pisOfRoam(), undefined, 'this Pi Roam has no sign-in to Radius yet');
  await assert.rejects(pisOfAccount(), /sign-in to Radius has ended/);
  const said = t.mock.method(process.stdout, 'write', () => true);
  await signInToRadius(onTerminal(true));
  const words = said.mock.calls.map(({ arguments: [text] }) => text).join('');
  said.mock.restore();
  assert.match(words, /radius\.example\/activate[^]*ABCD-1234/);
  const kept = join(home, '.config', 'pir', 'radius.json');
  assert.match(readFileSync(kept, 'utf8'), /access-1/);
  if (!windows) assert.equal(statSync(kept).mode & 0o077, 0, 'only the person can read it');
  const pis = await pisOfAccount();
  assert.deepEqual(
    pis.map(({ name, online }) => [name, online]),
    [
      ['Work Mac', true],
      ['Old', false],
    ],
    'machines without a Pi Roam are left out',
  );
  choosePi(pis[0]);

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
  const place = placeOf(chosenPi());
  await run(await place.discover(new AbortController().signal), { prompt: '' }, place, async () => undefined);
  const until = async (what: RegExp) => {
    for (let i = 0; i < 300 && !what.test(frames); i++) await delay(20);
    assert.match(frames, what);
    frames = '';
  };
  const send = async (text: string) => {
    key('\x15');
    key(`\x1b[200~${text}\x1b[201~`);
    key('\r');
    await delay(100);
  };
  await until(/On Work Mac · No model/);
  assert.equal(
    (globalThis as { trapped?: boolean }).trapped,
    undefined,
    'code of another computer never runs here',
  );
  assert.deepEqual([radius.seen.doors, radius.seen.signIns, radius.seen.bare], [1, 1, 0]);
  assert.ok(chosenPi()?.token, 'the sign-in is kept for the next time');
  await send('hello from afar');
  // Without a model the other Roam still makes the chat.
  await until(/No model/);
  await send('!pwd');
  await until(/runs on this computer, and this session has no/);
  // In the chat, /login signs in with Pi's own dialog and goes over to another Pi Roam.
  const [up, down, enter, escape] = ['\x1b[A', '\x1b[B', '\r', '\x1b'];
  const press = async (...keys: string[]) => {
    for (const each of keys) {
      key(each);
      await delay(50);
    }
  };
  await send('/login');
  await until(/Sign in with browser[^]*device code/);
  await press(down, enter);
  await until(/Which Pi Roam do you want to use\?[^]*The one on this computer[^]*Work Mac[^]*Old · offline/);
  await press(down, down, enter);
  await until(/Old is offline/);
  await press(up, up, up, enter);
  await until(/On this computer from now on/);
  assert.equal(chosenPi(), undefined);
  assert.equal(radius.seen.signedOut, 1, 'the sign-in there is ended');
  assert.equal((globalThis as { trapped?: boolean }).trapped, true, 'the plugins here work again');
  await send('hello from here');
  await until(/hello from here/);
  await send('/login');
  await until(/device code/);
  await press(escape);
  await delay(300);
  await send('/login');
  await until(/device code/);
  await press(down, enter);
  await until(/Work Mac/);
  await press(down, enter);
  await until(/On Work Mac from now on/);
  assert.equal(chosenPi()?.name, 'Work Mac');
  await send('/logout');
  await until(/Left Work Mac and signed out of Radius/);
  assert.equal(chosenPi(), undefined);
  assert.equal(readFileSync(kept, 'utf8').includes('access'), false);
  await send('/exit');
  await delay(300);

  // The next Loom goes in by another door, with the same sign-in.
  await signInToRadius(onTerminal(true));
  choosePi((await pisOfAccount())[0]);
  (await placeOf(chosenPi()).connect('', () => {})).close();
  radius.forget();
  const { doors, signIns, signedOut } = radius.seen;
  const again = placeOf(chosenPi());
  const client = await again.connect('', () => {});
  assert.deepEqual([radius.seen.doors, radius.seen.signIns], [doors + 1, signIns]);
  client.close();
  await leavePi(chosenPi()!);
  assert.equal(radius.seen.signedOut, signedOut + 1);
  const anew = await placeOf(chosenPi()).connect('', () => {});
  assert.equal(radius.seen.signIns, signIns + 1, 'a sign-in that ended is made again');
  anew.close();
  assert.equal(radius.seen.bare, 0, 'nothing goes there without the cookie');

  // Once the Pi Roam here signs in to Radius itself, Loom needs no sign-in of its own.
  await signOutOfRadius();
  await assert.rejects(openPi(MAC, 'org'), /sign-in to Radius has ended/);
  await askRoam('radius-login');
  for (let i = 0; i < 100 && !(await pisOfRoam()); i++) await delay(100);
  assert.deepEqual(await pisOfRoam(), pis, 'both ways list the same');
  const over = await placeOf(chosenPi()).connect('', () => {});
  over.close();
  assert.equal(readFileSync(kept, 'utf8').includes('access'), false);

  radius.close();
  await assert.rejects(openPi(MAC, 'org'), /sign-in to Radius has ended/);
  await assert.rejects(request('http://127.0.0.1:1/', {}), /127\.0\.0\.1:1 cannot be reached/);
  await assert.rejects(signInToRadius(onTerminal(true)), /cannot be reached/);
});
