// Links the Pi Roam packages of the installed desktop app, so the client always speaks the version Roam runs.
// `bin/loom` loads this before the client at every start: an app update brings a new runtime folder.
import { existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const scope = 'pi-roam/node_modules/@earendil-works';
const links = join(import.meta.dirname, 'node_modules/@earendil-works');

function builtAt(runtime) {
  try {
    return Date.parse(JSON.parse(readFileSync(join(runtime, 'build.json'), 'utf8')).committedAt) || 0;
  } catch {
    return 0;
  }
}

/** The runtime folder to use: `PIR_RUNTIME`, else the newest one the app unpacked. */
function findRuntime() {
  if (process.env.PIR_RUNTIME) return process.env.PIR_RUNTIME;
  const base = join(homedir(), 'Library/Application Support/Pi/runtime');
  if (!existsSync(base)) return;
  return readdirSync(base)
    .map((id) => join(base, id))
    .filter((runtime) => existsSync(join(runtime, scope, 'pi-roam/package.json')))
    .sort((a, b) => builtAt(b) - builtAt(a))[0];
}

function linkedTo(link) {
  try {
    return readlinkSync(link);
  } catch {
    return undefined;
  }
}

const runtime = findRuntime();
if (runtime) {
  mkdirSync(links, { recursive: true });
  for (const name of ['pi-roam', 'pi-durable']) {
    const link = join(links, name);
    const target = join(runtime, scope, name);
    if (linkedTo(link) === target) continue;
    // Renamed into place, so a second loom starting now never finds the link missing.
    const fresh = `${link}.${process.pid}`;
    symlinkSync(target, fresh, 'dir');
    renameSync(fresh, link);
  }
} else if (!existsSync(join(links, 'pi-roam'))) {
  console.error('loom: Pi Roam is not here yet. Install its desktop app and open it once.');
  process.exit(1);
}
