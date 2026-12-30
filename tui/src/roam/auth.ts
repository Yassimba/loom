import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SIGN_OUT_PATH } from '@earendil-works/pi-roam/v1';
import { findRoam } from './install.ts';
import { readPrivate, removePrivate, writePrivate } from './private-file.ts';

/** The Roam that runs on this computer, as `pi-roam list` names it. `signal` gives up asking. */
async function running(signal?: AbortSignal): Promise<{ port: number; dataDir: string } | undefined> {
  const roam = findRoam();
  if (!roam) throw Error('Pi Roam is not here anymore.');
  const { stdout } = await promisify(execFile)(
    roam.node,
    [join(roam.pkg, 'dist/pi-roam.js'), 'list', '--json'],
    { encoding: 'utf8', timeout: 8000, signal },
  );
  return JSON.parse(stdout).pis.find(
    (p: { name: string; state: string }) => p.name === 'default' && p.state === 'running',
  );
}

/** Where Roam runs on this computer. */
export async function discover(signal?: AbortSignal) {
  const { port = 0 } = (await running(signal)) ?? {};
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error(
      'Start Pi Roam first: open its app, or run pi-roam start. To use one on another computer, run loom login.',
    );
  return `http://127.0.0.1:${port}`;
}

/**
 * Has the Roam on this computer run one of the commands it keeps for its owner's programs, over the socket only they
 * reach. Nothing when it does not run, does not know the command or could not do it.
 */
export async function askRoam<T>(name: string, args?: object): Promise<T | undefined> {
  try {
    const here = await running();
    if (!here) return;
    // What `pi-roam` asks with itself. The package does not export it.
    const { askServer } = await import(pathToFileURL(join(findRoam()!.pkg, 'dist/src/local-socket.js')).href);
    const reply = await askServer(here.dataDir, { kind: 'command', name, ...(args && { args }) }, 25_000);
    return reply.answer?.kind === 'answer' ? reply.answer.value : undefined;
  } catch {
    return;
  }
}

/**
 * Trades a sign-in link for a token. Any link is tried, always at the Roam at `origin` and never at the host the link
 * names, so its secret stays on this computer.
 */
export async function redeem(link: string, origin: string): Promise<string> {
  const pasted = URL.parse(link.trim());
  const url = new URL(origin);
  url.pathname = pasted?.pathname ?? '';
  try {
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: pasted?.hash.slice(1) ?? '' }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error(`HTTP ${response.status} ${response.statusText}`);
    const { token } = await response.json();
    if (!token || typeof token !== 'string') throw Error('Pi Roam answered without a token.');
    return token;
  } catch (cause) {
    throw Error(
      `This link did not sign you in.
A sign-in link works once, for 10 minutes, and only for the Pi Roam on this computer.
The address of your Pi Roam in Radius is not a sign-in link.
To get a new link:
  1. Open the Pi Roam app, or ${origin} in a browser on this computer. Do not open it through Radius.
  2. Click your name at the top right, then “Sign in another device”.
     If you see a button “Sign in another browser on this device”, click it. Ignore the Radius link above it.
  3. Copy the link with “/sign-in/link/” in it, and run: loom login '<link>'`,
      { cause },
    );
  }
}
const file = (origin: string) => `local-${new URL(origin).port}.token`;
export const saved = (origin: string) => readPrivate(file(origin)) ?? '';

/**
 * Signs in to the Roam on this computer. It trusts the person who runs it here, and answers them a link that works once,
 * as `pi-roam login --link` prints it.
 */
export async function signInHere(origin: string): Promise<string> {
  const link = await askRoam<string>('owner-link');
  if (!link) throw Error('Pi Roam gave no way to sign in.');
  const token = await redeem(link, origin);
  writePrivate(file(origin), token);
  return token;
}

/** Signs in to the Roam on this computer as whom a link is for: somebody else than its owner. */
export async function useLink(link: string, origin: string) {
  writePrivate(file(origin), await redeem(link, origin));
}

export async function logout(origin: string) {
  const token = saved(origin);
  if (!token) return;
  const res = await fetch(origin + SIGN_OUT_PATH, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok && res.status !== 401) throw Error(`Could not revoke sign-in (${res.status})`);
  removePrivate(file(origin));
}
