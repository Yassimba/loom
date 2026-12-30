import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { until } from '@earendil-works/pi-roam/v1';
import { ControlPlugins } from '@earendil-works/pi-roam/v1/control';
import type { Client } from '../types.ts';
import { read } from './things.ts';

export type Found = { path: string; name: string };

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
