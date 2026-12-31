import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

export type Install = { pkg: string; node: string };

const NAME = '@earendil-works/pi-roam';

/** The layout of a runtime folder that the Mac app unpacks. */
const inRuntime = (runtime: string): Install => ({
  pkg: join(runtime, 'pi-roam/node_modules', NAME),
  node: join(runtime, 'node/bin/node'),
});
const isThere = ({ pkg }: Install) => existsSync(join(pkg, 'dist/pi-roam.js'));

function builtAt(runtime: string) {
  try {
    return Date.parse(JSON.parse(readFileSync(join(runtime, 'build.json'), 'utf8')).committedAt) || 0;
  } catch {
    return 0;
  }
}

/** The newest Roam from the Mac app. Each app update adds a runtime folder. */
function fromApp(): Install | undefined {
  const base = join(homedir(), 'Library/Application Support/Pi/runtime');
  if (process.platform !== 'darwin' || !existsSync(base)) return;
  return readdirSync(base)
    .map((id) => join(base, id))
    .sort((a, b) => builtAt(b) - builtAt(a))
    .map(inRuntime)
    .find(isThere);
}

function fromNpm(): Install | undefined {
  const beside = (createRequire(import.meta.url).resolve.paths(NAME) ?? []).map((folder) =>
    join(folder, NAME),
  );
  const onPath = (process.env.PATH ?? '').split(delimiter).flatMap((folder) => {
    // On Windows the command is a script beside node_modules. Elsewhere it links to dist/pi-roam.js in the
    // package.
    const packages = [join(folder, 'node_modules', NAME)];
    const command = join(folder, 'pi-roam');
    if (process.platform !== 'win32' && existsSync(command))
      packages.push(dirname(dirname(realpathSync(command))));
    return packages;
  });
  return [...beside, ...onPath].map((pkg) => ({ pkg, node: process.execPath })).find(isThere);
}

export function newerNodeFor({ pkg, node }: Install): string | undefined {
  if (node !== process.execPath) return;
  const { engines } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
  const needed = engines?.node?.match(/^>=\s*([\d.]+)$/)?.[1];
  if (needed && process.versions.node.localeCompare(needed, 'en', { numeric: true }) < 0) return needed;
}

export function findRoam(): Install | undefined {
  const named = process.env.PIR_RUNTIME;
  return named ? [inRuntime(named)].find(isThere) : (fromApp() ?? fromNpm());
}
