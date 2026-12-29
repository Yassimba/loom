#!/usr/bin/env node
// Loom speaks to Roam with the packages of the Roam installed here, so both are always the same version. They are
// found at every start and never copied, so this has to happen before the rest of Loom loads.
import module from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findRoam, newerNodeFor } from './roam/install.ts';

function stop(message: string): never {
  console.error(`loom: ${message}`);
  process.exit(1);
}

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 24 || (major === 24 && minor < 12))
  stop(`Node ${process.versions.node} is too old. Install Node 26 from https://nodejs.org.`);

const roam = findRoam();
const inRoam = roam && pathToFileURL(join(roam.pkg, 'package.json')).href;
module.registerHooks({
  resolve(specifier, context, next) {
    if (inRoam && /^@earendil-works\/pi-(roam|durable)(\/|$)/.test(specifier))
      return next(specifier, { ...context, parentURL: inRoam });
    // What build.mjs writes for the files of Pi that its package does not export.
    if (specifier.startsWith('pi-file:'))
      return next(
        new URL(specifier.slice(8), import.meta.resolve('@earendil-works/pi-coding-agent')).href,
        context,
      );
    return next(specifier, context);
  },
});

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
