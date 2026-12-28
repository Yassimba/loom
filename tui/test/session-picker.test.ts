import assert from 'node:assert/strict';
import test from 'node:test';
import type { SessionId } from '@earendil-works/pi-roam/v1';
import { pickSession, type Sessions } from '../src/tui/panels/session-picker.ts';
import type { Session } from '../src/types.ts';
import { panel, press, settle } from './panel.ts';

const session = (id: string, name: string, project: string, updated: number): Session => ({
  id: id as SessionId,
  name,
  project,
  updated,
});

function roam(allowed = true) {
  let rows = [
    session('s1', 'Zebra crossing', 'loom', Date.now() - 1000),
    session('s2', '', 'loom', Date.now() - 2000),
    session('s3', 'Apple pie', 'recipes', Date.now() - 3000),
  ];
  const calls: unknown[] = [];
  const said: string[] = [];
  const sessions: Sessions = {
    list: async () => rows.map((each) => ({ session: each, here: each.project === 'loom' })),
    async search(query) {
      calls.push(['search', query]);
      return query.includes('gravy') ? ['s2' as SessionId, 's3' as SessionId] : [];
    },
    async rename(id, name) {
      if (!allowed) throw Error('You cannot rename this session.');
      calls.push(['rename', id, name]);
      rows = rows.map((each) => (each.id === id ? { ...each, name } : each));
    },
    async archive(id) {
      if (!allowed) throw Error('You cannot archive this session.');
      calls.push(['archive', id]);
      rows = rows.filter((each) => each.id !== id);
    },
  };
  return { sessions, calls, said };
}

test('Pi’s session picker lists this project first, all on Tab, and opens the one chosen', async () => {
  const { sessions } = roam();
  const screen = panel();
  const picked = pickSession(sessions, screen.show, 's2' as SessionId);
  await settle();
  assert.match(screen.read(), /Zebra crossing[\s\S]*New session/);
  assert.doesNotMatch(
    screen.read(),
    /Apple pie| 0 /,
    'another project’s session, and a message count Roam does not have',
  );
  screen.key(press.tab);
  await settle();
  assert.match(screen.read(), /Apple pie.*recipes/);
  screen.key(...'apple', press.enter);
  assert.deepEqual(await picked, {
    open: session('s3', 'Apple pie', 'recipes', (await sessions.list())[2].session.updated),
  });

  const named = pickSession(sessions, screen.show);
  await settle();
  screen.key(press.ctrlN);
  assert.doesNotMatch(screen.read(), /New session/, 'a session without a name is left out');
  screen.key(press.escape);
  assert.equal(await named, undefined);
});

test('typing also finds sessions by what was said in them, once Roam answers', async () => {
  const { sessions, calls } = roam();
  const screen = panel();
  const answered = () => new Promise((resolve) => setTimeout(resolve, 200));
  const picked = pickSession(sessions, screen.show);
  await settle();
  screen.key(...'brown gravy');
  assert.doesNotMatch(screen.read(), /New session/);
  await answered();
  assert.deepEqual(calls, [['search', 'brown gravy']], 'asked once, when the typing stopped');
  assert.match(screen.read(), /New session/);
  assert.doesNotMatch(screen.read(), /Zebra|Apple/, 'nor a session of another project');
  screen.key(press.tab);
  await settle();
  assert.match(screen.read(), /Apple pie/, 'all projects are searched on Tab');
  screen.key(press.tab);
  await settle();
  screen.key('x');
  assert.doesNotMatch(screen.read(), /New session|Apple/, 'an old answer does not outlive its question');
  await answered();
  assert.match(screen.read(), /New session/);
  screen.key(press.enter);
  assert.equal(((await picked) as { open: Session }).open.id, 's2');
});

test('rename goes to Roam and shows at once; the delete key archives after Pi’s confirmation', async () => {
  const { sessions, calls, said } = roam();
  const screen = panel();
  const picked = pickSession(sessions, screen.show, undefined, (text) => said.push(text));
  await settle();
  screen.key(press.ctrlR);
  screen.key(press.ctrlU, ...'Stripes', press.enter);
  await settle();
  assert.deepEqual(calls, [['rename', 's1', 'Stripes']]);
  assert.match(screen.read(), /Stripes/);

  screen.key(press.ctrlD);
  assert.deepEqual(calls.length, 1);
  screen.key(press.escape);
  screen.key(press.ctrlD, press.enter);
  await settle();
  assert.deepEqual(calls.at(-1), ['archive', 's1']);
  assert.match(said.join(), /Archived/);
  await settle();
  assert.doesNotMatch(screen.read(), /Stripes/, 'the list was read again without it');
  assert.match(screen.read(), /New session/);
  screen.key(press.escape);
  assert.equal(await picked, undefined);
});

test('a session the person may not archive stays, with Roam’s reason', async () => {
  const { sessions, calls, said } = roam(false);
  const screen = panel();
  const picked = pickSession(sessions, screen.show, undefined, (text) => said.push(text));
  await settle();
  screen.key(press.ctrlD, press.enter);
  await settle();
  assert.deepEqual(calls, []);
  assert.match(said.join(), /cannot archive/);
  assert.match(screen.read(), /Zebra crossing/);
  screen.key(press.escape);
  await picked;
});

test('a refused rename says why and leaves the picker open', async () => {
  const { sessions, said } = roam(false);
  const screen = panel();
  const picked = pickSession(sessions, screen.show, undefined, (text) => said.push(text));
  await settle();
  screen.key(press.ctrlR);
  screen.key(...'zz', press.enter);
  await settle();
  assert.match(said.join(), /cannot rename/);
  assert.match(screen.read(), /Zebra crossing/);
  screen.key(press.escape);
  assert.equal(await picked, undefined);
});
