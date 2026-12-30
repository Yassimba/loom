import * as sessions from '@earendil-works/pi-roam/v1/sessions';
import type { SessionId } from '@earendil-works/pi-roam/v1';
import type { Client } from '../types.ts';
import { follow, read } from './things.ts';

export type Spend = { total: number; agents: { name: string; cost: number }[] };

export function followSpend(c: Client, session: SessionId, update: (spend: Spend) => void) {
  const { promise: stopped, resolve: stop } = Promise.withResolvers<void>();
  // Older Roam versions lack this export. Reading it from the module lets them load, without a cost.
  read(c, sessions.SessionSpend, { session }, async (ref) => {
    if (!ref.spend) return;
    await follow(
      c,
      ref.spend,
      stopped,
      (spend) => {
        if (!spend) return;
        const agents = spend.conversations
          .map(({ conversation, name, costs }) => ({
            name: conversation === spend.main ? 'main' : name,
            cost: costs.total,
          }))
          .sort((a, b) => b.cost - a.cost);
        update({ total: agents.reduce((sum, { cost }) => sum + cost, 0), agents });
      },
      () => {},
    );
  }).catch(() => {});
  return stop;
}
