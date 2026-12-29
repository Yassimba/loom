import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { checkForUpdate, update } from '../src/update.ts';

for (const name of ['PI_OFFLINE', 'PI_SKIP_VERSION_CHECK']) delete process.env[name];
const { signal } = new AbortController();
const npmSays = (t: TestContext, answer: () => Response) =>
  t.mock.method(globalThis, 'fetch', async () => answer());

test('a newer release on npm is told, and the same or an older one is not', async (t) => {
  npmSays(t, () => Response.json({ version: '3.10.0' }));
  assert.equal(await checkForUpdate(signal, '3.9.0'), '3.10.0');
  assert.equal(await checkForUpdate(signal, '3.10.0'), undefined);
  assert.equal(await checkForUpdate(signal, '3.11.0'), undefined);
});

test('what is no version, or no answer, tells nothing', async (t) => {
  const answers = [
    () => Response.json({ version: '9.9.9; rm -rf /' }),
    () => Response.json({}),
    () => new Response('nope', { status: 404 }),
    () => {
      throw Error('offline');
    },
  ];
  for (const answer of answers) {
    npmSays(t, answer);
    assert.equal(await checkForUpdate(signal, '3.9.0'), undefined);
  }
});

test('nothing is asked where Pi would not ask, nor from a checkout', async (t) => {
  const asked = npmSays(t, () => Response.json({ version: '3.10.0' }));
  for (const name of ['PI_OFFLINE', 'PI_SKIP_VERSION_CHECK']) {
    process.env[name] = '1';
    assert.equal(await checkForUpdate(signal, '3.9.0'), undefined, name);
    delete process.env[name];
  }
  assert.equal(await checkForUpdate(signal, '0.0.0'), undefined);
  assert.equal(asked.mock.callCount(), 0);
});

test('loom update says why it cannot: no answer from npm, or a checkout', async (t) => {
  npmSays(t, () => {
    throw Object.assign(Error('fetch failed'), { cause: Object.assign(Error(), { code: 'ENOTFOUND' }) });
  });
  await assert.rejects(update(), /Could not determine the latest loom version: fetch failed \(ENOTFOUND\)/);
  npmSays(t, () => Response.json({ version: '3.10.0' }));
  await assert.rejects(update(), /Cannot update this installation[^]*source checkout/);
});
