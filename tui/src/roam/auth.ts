import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, renameSync, rmSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { SIGN_OUT_PATH } from '@earendil-works/pi-roam/v1';

export function discover() {
  const pkg = realpathSync(new URL('../../node_modules/@earendil-works/pi-roam', import.meta.url));
  const raw = execFileSync(
    resolve(pkg, '../../../../node/bin/node'),
    [join(pkg, 'dist/pi-roam.js'), 'list', '--json'],
    { encoding: 'utf8', timeout: 8000 },
  );
  const port = JSON.parse(raw).pis.find(
    (p: { name: string; state: string }) => p.name === 'default' && p.state === 'running',
  )?.port;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Start Pi Roam first.');
  return `http://127.0.0.1:${port}`;
}
function tailscaleSelf(): string | undefined {
  try {
    const raw = execFileSync('tailscale', ['status', '--json'], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return JSON.parse(raw).Self.DNSName.toLowerCase().replace(/\.$/, '');
  } catch {
    return undefined;
  }
}

/** Whether `url` is a device link to this Mac under its own Tailscale name, the one host besides loopback Loom trusts. */
function isThisMacsTailscaleDeviceLink(url: URL, self: () => string | undefined) {
  return (
    url.protocol === 'https:' &&
    !url.port &&
    url.hostname.endsWith('.ts.net') &&
    url.pathname.endsWith('/sign-in/link/') &&
    url.hostname === self()
  );
}

/**
 * The path and token of a sign-in link for the Roam at `origin`. The token is then redeemed at `origin` itself,
 * never at the host the link names.
 */
export function parseLink(link: string, origin: string, self = tailscaleSelf) {
  const url = URL.parse(link.trim());
  if (url && url.hostname === 'localhost') url.hostname = '127.0.0.1';
  if (
    !url ||
    (url.origin !== origin && !isThisMacsTailscaleDeviceLink(url, self)) ||
    url.username ||
    url.password ||
    !/^\/(?:_pi-roam|_p4)\/sign-in\/(?:link|owner)\/$/.test(url.pathname) ||
    url.hash.length < 2
  )
    throw Error('Expected a sign-in link for this local Roam instance.');
  return { path: url.pathname, token: url.hash.slice(1) };
}
const dir = join(homedir(), '.config', 'pir');
const file = (origin: string) => join(dir, `local-${new URL(origin).port}.token`);
export function saved(origin: string) {
  try {
    return readFileSync(file(origin), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw e;
  }
}
export async function login(origin: string) {
  if (saved(origin)) throw Error('Already signed in. Run loom logout before signing in again.');
  if (!process.stdin.isTTY) throw Error('Run loom login in an interactive terminal.');
  console.log('Roam → Your settings → Sign-ins and security → Sign in another device');
  process.stdout.write(`Paste this Mac’s local or Tailscale device link (hidden): `);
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
  const { path, token } = parseLink(link, origin);
  const response = await fetch(origin + path, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error(`Sign-in refused (${response.status}). Create a fresh device link.`);
  const data = await response.json();
  if (!data.token || typeof data.token !== 'string') throw Error('Sign-in did not issue a token.');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = file(origin) + randomUUID();
  writeFileSync(temp, data.token, { mode: 0o600, flag: 'wx' });
  renameSync(temp, file(origin));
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
  rmSync(file(origin), { force: true });
}
