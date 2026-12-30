import { once } from 'node:events';
import { createServer, type IncomingMessage, request } from 'node:http';
import type { AddressInfo } from 'node:net';

const read = async (from: AsyncIterable<Buffer>) => {
  let all = '';
  for await (const chunk of from) all += chunk;
  return all;
};

/** Radius names each computer with a UUID. */
const id = (n: number) => `${n}0000000-0000-4000-8000-000000000000`;
export const MAC = id(1);

/** Radius and its way to one Pi Roam: a sign-in by code, the list, a door, and a relay that asks for its cookie. */
export async function standIn(ownerLink: () => string) {
  /** Where the Pi Roam behind the relay is. */
  const pi = { origin: '' };
  const seen = { approved: false, refreshed: 0, doors: 0, signIns: 0, signedOut: 0, bare: 0 };
  let cookies = new Set<string>();
  const inside = ({ headers }: IncomingMessage) => cookies.has(headers.cookie ?? '');
  const on = (req: IncomingMessage) => ({
    hostname: '127.0.0.1',
    port: new URL(pi.origin).port,
    path: req.url,
    method: req.method,
    // What Radius's relay sends on: the request as the Pi knows its own address.
    headers: { ...req.headers, host: new URL(pi.origin).host, origin: pi.origin, cookie: '' },
  });
  const server = createServer(async (req, res) => {
    const json = (status: number, body: object) =>
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const url = new URL(req.url!, at());
    const token = (n: number) => ({
      access_token: `access-${n}`,
      refresh_token: `refresh-${n}`,
      expires_in: 3600,
    });
    switch (url.pathname) {
      case '/v1/oauth':
        return json(200, { authorizationEndpoint: `${at()}/authorize` });
      case '/authorize': {
        const back = new URL(url.searchParams.get('redirect_uri')!);
        back.search = new URLSearchParams({ code: 'code', state: url.searchParams.get('state')! }).toString();
        return res.writeHead(302, { location: back.href }).end();
      }
      case '/v1/oauth/device':
        return json(200, {
          device_code: 'device',
          user_code: 'ABCD-1234',
          verification_uri: 'https://radius.example/activate',
          expires_in: 60,
          interval: 1,
        });
      case '/v1/oauth/token': {
        const body = new URLSearchParams(await read(req));
        if (body.get('grant_type') === 'refresh_token') return json(200, token(++seen.refreshed + 1));
        if (body.get('grant_type') !== 'authorization_code' && !seen.approved) {
          seen.approved = true;
          return json(400, { error: 'authorization_pending' });
        }
        return json(200, token(1));
      }
      case '/v1/context':
        return json(200, {
          actor: { principal_id: 'usr_me', email: 'me@example.com' },
          organization: { id: 'org', name: 'Me' },
        });
      case '/v1/config':
        return json(200, { baseUrl: at(), models: [] });
      case '/v1/pi/servers':
        if (!/^Bearer access-\d$/.test(req.headers.authorization ?? '')) return json(401, {});
        return json(200, {
          servers: [
            {
              serverId: id(0),
              kind: 'pi',
              name: 'Old',
              status: 'offline',
              lastSeenAt: '2026-01-01T00:00:00Z',
              organization: { id: 'org', name: 'Me' },
            },
            {
              serverId: MAC,
              kind: 'pi',
              name: 'Work Mac',
              status: 'online',
              lastSeenAt: '2026-01-01T00:00:00Z',
              organization: { id: 'org', name: 'Me' },
            },
            {
              serverId: id(2),
              kind: 'env',
              name: 'A machine',
              status: 'online',
              lastSeenAt: '2026-01-01T00:00:00Z',
              organization: { id: 'org', name: 'Me' },
            },
          ],
        });
      case `/v1/pi/servers/org/${MAC}/open`:
        return json(200, { url: `${at()}/enter?grant=${++seen.doors}` });
      case '/enter': {
        const cookie = `door=${url.searchParams.get('grant')}`;
        cookies.add(cookie);
        return res.writeHead(302, { 'set-cookie': `${cookie}; Path=/; HttpOnly`, location: '/' }).end();
      }
    }
    if (!inside(req)) {
      seen.bare++;
      return json(403, {});
    }
    // The Pi's own route believes only its relay, so this one signs in as the owner in its place.
    if (url.pathname === '/_pi-roam/sign-in/radius/') {
      seen.signIns++;
      const link = new URL(ownerLink());
      const answer = await fetch(pi.origin + link.pathname, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: link.hash.slice(1) }),
      });
      return json(200, (await answer.json()) as object);
    }
    if (url.pathname.endsWith('/sign-out')) seen.signedOut++;
    req.pipe(request(on(req), (answer) => answer.pipe(res.writeHead(answer.statusCode!, answer.headers))));
  });
  server.on('upgrade', (req, socket, head) => {
    if (!inside(req)) {
      seen.bare++;
      return socket.destroy();
    }
    const up = request(on(req));
    up.on('upgrade', (answer, upstream, rest) => {
      const lines = Object.entries(answer.headers).map(([name, value]) => `${name}: ${value}`);
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join('\r\n')}\r\n\r\n`);
      socket.write(rest);
      upstream.write(head);
      upstream.pipe(socket).pipe(upstream);
      for (const each of [socket, upstream]) each.on('error', () => (socket.destroy(), upstream.destroy()));
    });
    up.on('response', () => socket.destroy());
    up.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const at = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    at: at(),
    pi,
    seen,
    /** Radius forgets who is inside, as it does after a while. */
    forget: () => (cookies = new Set()),
    close: () => (server.closeAllConnections(), server.close()),
  };
}
