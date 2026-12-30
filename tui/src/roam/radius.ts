import { SIGN_OUT_PATH } from '@earendil-works/pi-roam/v1';
import { connect, SignInRequired } from './connection.ts';
import { readPrivate, removePrivate, writePrivate } from './private-file.ts';
import { openPi, type RadiusPi, request } from './radius-account.ts';

/** The one that Loom opens, and what signs Loom in there. */
export type Chosen = Pick<RadiusPi, 'server' | 'organization' | 'name'> & { token?: string };

const CHOICE = 'radius-pi.json';
/** What the owner reads in the list of sign-ins. */
const AGENT = 'loom, in a terminal';

export function chosenPi(): Chosen | undefined {
  const raw = readPrivate(CHOICE);
  return raw === undefined ? undefined : JSON.parse(raw);
}
export const choosePi = (pi: Chosen | undefined) =>
  pi ? writePrivate(CHOICE, JSON.stringify(pi)) : removePrivate(CHOICE);

/** A way in through Radius. Its cookie lasts a while, so each connection gets a new one. */
type Door = { origin: string; headers: { cookie: string; origin: string; 'user-agent': string } };

async function enter({ server, organization, name }: Chosen): Promise<Door> {
  const url = await openPi(server, organization);
  if (!url) throw Error(`${name} is not there, or no longer shared with you. Run loom login.`);
  // The answer sends a browser on to the page. Only its cookie matters here.
  const opened = await request(url, { redirect: 'manual' });
  const cookie = opened.headers
    .getSetCookie()
    .map((line) => line.split(';', 1)[0])
    .join('; ');
  if (!cookie) throw Error(`${name} cannot be reached through Radius (HTTP ${opened.status}).`);
  const { origin } = new URL(url);
  return { origin, headers: { cookie, origin, 'user-agent': AGENT } };
}

/** Signs in to a Pi Roam as the person Radius knows, the way Radius's own page does. */
async function signIn({ origin, headers }: Door, name: string): Promise<string> {
  const answer = await request(`${origin}/_pi-roam/sign-in/radius/`, {
    method: 'POST',
    headers,
  });
  const body = (await answer.json().catch(() => ({}))) as { token?: unknown; refused?: unknown };
  if (typeof body.token === 'string') return body.token;
  if (body.refused === 'no-access') throw Error(`${name} is not shared with you. Ask its owner.`);
  throw Error(`${name} did not sign you in (HTTP ${answer.status}).`);
}

/** Connects to the chosen Pi Roam through Radius. */
export async function connectThroughRadius(pi: Chosen, lost: () => void) {
  const door = await enter(pi);
  const over = (token: string) => connect(door.origin, token, lost, door.headers);
  const known = pi.token;
  if (known)
    try {
      return { client: await over(known), door };
    } catch (error) {
      if (!(error instanceof SignInRequired)) throw error;
    }
  pi.token = await signIn(door, pi.name);
  // Kept only while it is the one Loom opens: another Loom may have chosen since.
  if (chosenPi()?.server === pi.server) choosePi(pi);
  return { client: await over(pi.token), door };
}

/** Ends Loom's sign-in at a Pi Roam. One that cannot be reached keeps it until it is ended there. */
export async function leavePi(pi: Chosen) {
  if (!pi.token) return;
  const { origin, headers } = await enter(pi);
  const answer = await request(origin + SIGN_OUT_PATH, {
    method: 'POST',
    headers: { ...headers, authorization: `Bearer ${pi.token}` },
  });
  if (!answer.ok && answer.status !== 401) throw Error(`Could not end the sign-in (${answer.status})`);
}
