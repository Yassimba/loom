import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { redeem } from '../src/roam/auth.ts';

const LINK = '/_pi-roam/sign-in/link/';

test('any link is tried at the local Roam, whatever host it names', async (t) => {
  const roam = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const good = req.url === LINK && JSON.parse(body).token === 'secret';
    res.writeHead(good ? 200 : req.url === LINK ? 403 : 404).end(JSON.stringify({ token: 'signed-in' }));
  }).listen(0, '127.0.0.1');
  await once(roam, 'listening');
  t.after(() => roam.close());
  const origin = `http://127.0.0.1:${(roam.address() as AddressInfo).port}`;

  for (const host of [origin, 'http://localhost:1', 'https://mac.tail.ts.net', 'https://pi.example.org'])
    assert.equal(await redeem(` ${host}${LINK}#secret\n`, origin), 'signed-in');

  for (const [link, status] of [
    ['https://radius.example.org/pi/team/123', 404],
    [`${origin}${LINK}#used-secret`, 403],
    ['https://example.org//other.invalid/#secret', 404],
    ['x:@other.invalid/#secret', 404],
    ['secret', 404],
    ['', 404],
  ] as const)
    await assert.rejects(redeem(link, origin), (e: Error) => {
      assert.match(e.message, /did not sign you in[^]*Radius[^]*To get a new link/);
      assert.match((e.cause as Error).message, new RegExp(`^HTTP ${status} `));
      return !`${e.message}${e.cause}`.includes('secret');
    });
});

test('a Roam that is not there keeps the original error', async () => {
  await assert.rejects(redeem(`http://localhost${LINK}#secret`, 'http://127.0.0.1:9'), (e: Error) =>
    Boolean(e.cause),
  );
});
