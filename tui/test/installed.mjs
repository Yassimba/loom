// Installs Loom as people do, from the package npm would get, then signs it in to a Pi Roam of its own.
// Give it a folder that has, or gets, both packages: `npm run installed`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const windows = process.platform === 'win32';
const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'loom-installed-')));
const prefix = join(home, 'npm');
const bin = windows ? prefix : join(prefix, 'bin');
const run = (command, args, env = process.env) =>
  // The commands npm makes on Windows are scripts, which only a shell starts. No argument here has a space.
  execFileSync(command, args, {
    env,
    encoding: 'utf8',
    shell: windows,
    stdio: ['ignore', 'pipe', 'inherit'],
  });

mkdirSync(prefix, { recursive: true });
const [{ filename }] = JSON.parse(run('npm', ['pack', '--json', '--silent', '--pack-destination', home]));
run('npm', [
  'install',
  '--global',
  '--prefix',
  prefix,
  join(home, filename),
  '@earendil-works/pi-roam@latest',
]);

const env = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  LOCALAPPDATA: join(home, 'AppData', 'Local'),
  PATH: bin + delimiter + process.env.PATH,
};
const loom = (...args) => run('loom', args, env);
try {
  const started = run('pi-roam', ['start', '--port', '0'], env);
  const link = new URL(started.match(/http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+/)[0]);
  const answer = await fetch(link.origin + link.pathname, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: link.hash.slice(1) }),
  });
  const { token } = await answer.json();
  mkdirSync(join(home, '.config', 'pir'), { recursive: true });
  writeFileSync(join(home, '.config', 'pir', `local-${link.port}.token`), token);

  assert.match(loom('--version'), /Pi Roam terminal/);
  assert.match(loom('doctor'), /Chord connected/);
  loom('logout');
  console.log('Loom installs, starts and signs in.');
} finally {
  run('pi-roam', ['stop'], env);
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
