import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { SIGN_OUT_PATH } from '@earendil-works/pi-roam/v1';
import { findRoam } from './install.ts';
import { privatePath, readPrivate, writePrivate } from './private-file.ts';

/** Where Roam runs on this computer. `signal` gives up asking. */
export async function discover(signal?: AbortSignal) {
  const roam = findRoam();
  if (!roam) throw Error('Pi Roam is not here anymore.');
  const { stdout } = await promisify(execFile)(
    roam.node,
    [join(roam.pkg, 'dist/pi-roam.js'), 'list', '--json'],
    { encoding: 'utf8', timeout: 8000, signal },
  );
  const port = JSON.parse(stdout).pis.find(
    (p: { name: string; state: string }) => p.name === 'default' && p.state === 'running',
  )?.port;
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error('Start Pi Roam first: open its app, or run pi-roam start.');
  return `http://127.0.0.1:${port}`;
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
  3. Copy the link with “/sign-in/link/” in it, run loom login again and paste it.`,
      { cause },
    );
  }
}
const file = (origin: string) => `local-${new URL(origin).port}.token`;
export const saved = (origin: string) => readPrivate(file(origin)) ?? '';
export async function login(origin: string) {
  if (saved(origin)) throw Error('Already signed in. Run loom logout before signing in again.');
  if (!process.stdin.isTTY) throw Error('Run loom login in an interactive terminal.');
  console.log('1. In Pi Roam on this computer (not through Radius), click your name at the top right.');
  console.log(
    '2. Click “Sign in another device”. If you see a button “Sign in another browser on this device”, click it.',
  );
  console.log('3. Copy the link with “/sign-in/link/” in it. A Radius link does not work here.');
  process.stdout.write(`Paste the link here and press Enter (it stays invisible): `);
  const rl = createInterface({
    input: process.stdin,
    output: new Writable({
      write(_chunk, _enc, done) {
        done();
      },
    }),
    terminal: true,
  });
  rl.once('SIGINT', () => {
    rl.close();
    process.exit(130);
  });
  let link: string;
  try {
    link = await rl.question('');
  } finally {
    rl.close();
    console.log();
  }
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
  rmSync(privatePath(file(origin)), { force: true });
}
