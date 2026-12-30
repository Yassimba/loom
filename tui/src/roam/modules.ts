// Loom speaks to Roam with the packages of the Roam installed here, so both are always the same version. They are
// found at every start and never copied.
import module from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Install } from './install.ts';

/** Makes every import of Roam's packages, also one in a plugin, find those of `roam`. */
export function findModulesOf(roam: Install | undefined) {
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
}
