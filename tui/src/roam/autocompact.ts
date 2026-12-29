import { PI_WORKSPACE } from '@earendil-works/pi-roam/v1';
import type { Client } from '../types.ts';
import { AutocompactKind, type Budget } from './autocompact-kind.ts';
import { read, thingHere, valueOnce } from './things.ts';

async function kept(c: Client) {
  const thing = await thingHere(c, PI_WORKSPACE, AutocompactKind.name);
  if (!thing)
    throw Error(
      'The budget needs Loom’s Auto-compact budget in Pi Roam. Install Loom or turn it on under Plugins.',
    );
  return { workspace: PI_WORKSPACE, thing };
}

/** The auto-compact budget of every session. */
export async function budget(c: Client): Promise<Budget> {
  return read(c, AutocompactKind.contract, await kept(c), async (ref) => {
    if (!ref.tokens) throw Error('You cannot see the auto-compact budget.');
    return valueOnce(c, ref.tokens);
  });
}

export async function setBudget(c: Client, tokens: Budget): Promise<void> {
  await read(c, AutocompactKind.contract, await kept(c), async (ref) => {
    if (!ref.set) throw Error('You cannot change the auto-compact budget.');
    await ref.set({ tokens }, c.ctx);
  });
}
