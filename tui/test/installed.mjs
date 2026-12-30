// Installs Loom as people do, from the package npm would get, then lets it sign in to a Pi Roam of its own.
// Give it a folder that has, or gets, both packages: `npm run installed`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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
const install = (...packages) =>
  run('npm', ['install', '--global', '--prefix', prefix, join(home, filename), ...packages]);

const env = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  LOCALAPPDATA: join(home, 'AppData', 'Local'),
  PATH: bin + delimiter + process.env.PATH,
};
const loom = (...args) => run('loom', args, env);

function updatesWithoutRoam() {
  install();
  const withoutRoam = { ...env, PIR_RUNTIME: home };
  // Pi finds a prefix that npm is not set to, except on Windows.
  if (windows) withoutRoam.npm_config_prefix = prefix;
  assert.match(run('loom', ['update'], withoutRoam), /Updated loom from 0\.0\.0 to \d/);
  const { version } = JSON.parse(run('npm', ['ls', '-g', '--prefix', prefix, '--json'])).dependencies[
    '@yassimba/loom-tui'
  ];
  assert.notEqual(version, '0.0.0');
}
updatesWithoutRoam();

install('@earendil-works/pi-roam@latest');
try {
  run('pi-roam', ['start', '--port', '0'], env);
  assert.match(loom('--version'), /loom 0\.0\.0 · Pi Roam terminal/);
  // Nobody has to sign in to the Pi Roam of their own computer.
  assert.match(loom('doctor'), /Connected to the Pi Roam on this computer as /);
  loom('logout');
  assert.match(loom('sessions') + loom('doctor'), /Connected to the Pi Roam/);
  // A sign-in that Pi Roam no longer knows is made again.
  const kept = join(home, '.config', 'pir');
  const tokens = readdirSync(kept).filter((name) => /^local-\d+\.token$/.test(name));
  assert.equal(tokens.length, 1);
  writeFileSync(join(kept, tokens[0]), 'ended');
  assert.match(loom('doctor'), /Connected to the Pi Roam/);
  console.log('Loom updates without Roam, installs, starts and signs in.');
} finally {
  run('pi-roam', ['stop'], env);
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
