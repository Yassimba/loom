import type { Roam } from '../link.ts';
import { discover, saved, signInHere } from './auth.ts';
import { connect, SignInRequired } from './connection.ts';
import { type Chosen, connectThroughRadius } from './radius.ts';

/** The Roam on this computer. */
const here: Roam = {
  discover,
  async connect(origin, lost) {
    const token = saved(origin);
    if (token)
      try {
        return await connect(origin, token, lost);
      } catch (error) {
        if (!(error instanceof SignInRequired)) throw error;
      }
    return connect(origin, await signInHere(origin), lost);
  },
};

export const addressOf = ({ server }: Pick<Chosen, 'server'>) => `radius:${server}`;

/** The Roam reached through Radius that a person chose, else the one on this computer. */
export function placeOf(chosen: Chosen | undefined): Roam {
  if (!chosen) return here;
  let door: Awaited<ReturnType<typeof connectThroughRadius>>['door'];
  return {
    elsewhere: chosen.name,
    discover: async () => addressOf(chosen),
    async connect(_origin, lost) {
      const made = await connectThroughRadius(chosen, lost);
      door = made.door;
      return made.client;
    },
    send: (url, body) =>
      fetch(new URL(url, door.origin), { method: 'PUT', body, headers: door.headers, redirect: 'error' }),
  };
}
