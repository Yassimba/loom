#!/usr/bin/env node
import { findRoam, newerNodeFor } from './roam/install.ts';
import { findModulesOf } from './roam/modules.ts';

function stop(message: string): never {
  console.error(`loom: ${message}`);
  process.exit(1);
}

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 24 || (major === 24 && minor < 12))
  stop(`Node ${process.versions.node} is too old. Install Node 26 from https://nodejs.org.`);

const roam = findRoam();
// Before the rest of Loom loads.
findModulesOf(roam);

async function updateWithoutRoam(): Promise<never> {
  const { update } = await import('./update.ts');
  await update().catch((error) => stop(error.message));
  process.exit();
}
if (process.argv.length === 3 && process.argv[2] === 'update') await updateWithoutRoam();

if (!roam)
  stop(
    process.platform === 'darwin'
      ? 'Pi Roam is not here yet. Install its app and open it once.'
      : `Pi Roam is not here yet. With Node 26.15.1 or newer (this is ${process.versions.node}), run: npm install -g @earendil-works/pi-roam@latest`,
  );

const needed = newerNodeFor(roam);
if (needed)
  stop(
    `Pi Roam needs Node ${needed} or newer; this is ${process.versions.node}. Update it from https://nodejs.org.`,
  );

await import('./cli.ts');
