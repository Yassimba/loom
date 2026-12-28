import * as sessions from '@earendil-works/pi-roam/v1/sessions';
import type { SessionId } from '@earendil-works/pi-roam/v1';
import type { Client } from '../types.ts';
import { follow, read } from './things.ts';

/** What a session has cost in dollars: its main conversation, every subagent and their tools. */
export type Spend = { total: number; agents: { name: string; cost: number }[] };

/** Tells `update` what a session has cost, at every change, until it is called off. */
export function followSpend(c: Client, session: SessionId, update: (spend: Spend) => void) {
  const { promise: stopped, resolve: stop } = Promise.withResolvers<void>();
  // Taken off the module, which an older Roam loads without it: that one tells no cost.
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
