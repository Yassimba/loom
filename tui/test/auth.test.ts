import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { parseLink } from '../src/roam/auth.ts';
const url = 'http://127.0.0.1:8799';
test('device link exchange targets only the chosen local instance', () => {
  fc.assert(
    fc.property(fc.uuid(), (token) =>
      assert.deepEqual(parseLink(`http://localhost:8799/_pi-roam/sign-in/link/#${token}`, url), {
        path: '/_pi-roam/sign-in/link/',
        token,
      }),
    ),
  );
});
test('reject unexpected servers, endpoints and missing fragments without echoing secrets', () => {
  for (const link of [
    'https://example.org/_pi-roam/sign-in/link/#secret',
    'http://localhost:9900/_pi-roam/sign-in/link/#secret',
    url + '/admin#secret',
    url + '/_pi-roam/sign-in/link/',
    'secret',
  ])
    assert.throws(
      () => parseLink(link, url),
      (e: Error) => !e.message.includes('secret'),
    );
});

test('accept only the verified local Tailscale device link and retain a local path', () => {
  const self = () => 'mac.tail.ts.net';
  const path = '/_pi-roam/sign-in/link/';
  assert.deepEqual(parseLink(`https://mac.tail.ts.net${path}#sample`, url, self), { path, token: 'sample' });
  for (const host of ['https://other.tail.ts.net', 'http://mac.tail.ts.net', 'https://mac.tail.ts.net:9999'])
    assert.throws(() => parseLink(`${host}${path}#sample`, url, self));
  assert.throws(() => parseLink(`https://mac.tail.ts.net${path}#sample`, url, () => undefined));
});
