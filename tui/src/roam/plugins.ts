import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { until } from '@earendil-works/pi-roam/v1';
import { ControlPlugins } from '@earendil-works/pi-roam/v1/control';
import type { Client } from '../types.ts';
import { read } from './things.ts';

/** A file to load, and what people call the extension in it. */
export type Found = { path: string; name: string };

/**
 * The `tui.ts` of every Pi Roam plugin that is on, in the order Roam lists them. Roam shows its plugins only to its
 * owner, so anyone else gets none: this never runs code that the person could not have installed.
 */
export async function pluginExtensions(c: Client): Promise<Found[]> {
  return read(c, ControlPlugins, {}, async (ref) => {
    let list = await until(ref.plugins, () => true, c.ctx);
    while (list.moreAfter) {
      const had = list.rows.length;
      await ref.more(c.ctx);
      list = await until(ref.plugins, ({ rows, moreAfter }) => rows.length > had || !moreAfter, c.ctx);
    }
    return list.rows
      .filter((row) => row.switch && (row.switch.kind === 'required' || row.switch.on))
      .flatMap(({ root, plugin, manifest }) =>
        ['tui.ts', 'tui.js']
          .map((file) => join(root, plugin, file))
          .filter(existsSync)
          .slice(0, 1)
          .map((path) => ({ path, name: manifest?.title ?? plugin })),
      );
  });
}
