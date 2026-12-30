import module from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Install } from './install.ts';

export function findModulesOf(roam: Install | undefined) {
  const inRoam = roam && pathToFileURL(join(roam.pkg, 'package.json')).href;
  module.registerHooks({
    resolve(specifier, context, next) {
      if (inRoam && /^@earendil-works\/pi-(roam|durable)(\/|$)/.test(specifier))
        return next(specifier, { ...context, parentURL: inRoam });
      if (specifier.startsWith('pi-file:'))
        return next(
          new URL(specifier.slice(8), import.meta.resolve('@earendil-works/pi-coding-agent')).href,
          context,
        );
      return next(specifier, context);
    },
  });
}
