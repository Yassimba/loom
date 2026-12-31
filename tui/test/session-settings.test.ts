import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { parseFolders } from '../../extensions/pi-add-dir/src/session-folders.ts';
import { Link } from '../src/link.ts';
import { prefer } from '../src/roam/preferences.ts';
import { detail, draftScratch, listSessions } from '../src/roam/sessions.ts';
import { SessionSettings } from '../src/session-settings.ts';
import type { Settings } from '../src/types.ts';
import { FakeRoam, gate, start } from './fake-roam.ts';
import { press } from './panel.ts';



beforeEach(() => prefer({ thinking: {}, model: undefined }));

async function until(what: string, done: () => unknown) {
  for (let i = 0; i < 300 && !done(); i++) await delay(10);
  assert.ok(done(), `never happened: ${what}`);
}

test('a level chosen while Roam makes the session counts for the first message', async (t) => {
  const roam = new FakeRoam();
  const { enter, key, see } = await start(t, roam);
  const reading = gate();
  let sentWith: string | undefined;
  let asked = false;
  roam.hold = async (what) => {
    if (what === 'detail') {
      asked = true;
      await reading.promise;
    }
    if (what === 'submit') sentWith = roam.sessions[0].model?.thinking;
  };
  await enter('hello');
  await until('Roam makes the session', () => asked);
  key(press.shiftTab);
  await see(/low/);
  reading.open();
  await until('the message is sent', () => roam.submitted.length);
  assert.equal(sentWith, 'low');
});

test('going back to the old level counts, also when the session was read again meanwhile', async (t) => {
  const roam = new FakeRoam();
  roam.thinkingLevels = ['off', 'low'];
  const session = roam.add('s1', 's1', true);
  const { key, see } = await start(t, roam, { session: 's1' });
  const choosing = gate();
  let writing = false;
  let read = 0;
  roam.hold = async (what) => {
    if (what === 'list') read++;
    if (what !== 'model') return;
    writing = true;
    await choosing.promise;
  };
  key(press.shiftTab);
  await until('the level is on its way', () => writing);
  session.busy = false;
  roam.view('s1').changed();
  await delay(100);
  choosing.open();
  await until('Roam has the new level', () => session.model?.thinking === 'low');
  await until('the session is read again', () => read);
  await see(/low/);
  key(press.shiftTab);
  await until('Roam has the old level again', () => session.model?.thinking === 'off');
});

test('a refused setting holds the message, and Enter then sends it with the old one', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('s1');
  const { enter, key, see, read } = await start(t, roam, { session: 's1' });
  const choosing = gate();
  roam.hold = async (what) => {
    if (what !== 'model') return;
    await choosing.promise;
    throw Error('Only the owner may change the model.');
  };
  key(press.shiftTab);
  await see(/low/);
  await enter('hello');
  choosing.open();
  await see(/Only the owner may change the model\./);
  await see(/Your message is still in the editor/);
  assert.doesNotMatch(read(), /• low/, 'the footer shows what Roam has');
  assert.equal(roam.submitted.length, 0);
  key(press.enter);
  await until('the message is sent', () => roam.submitted.length);
  assert.equal(session.model, undefined, 'with the old level');
});

test('a refused name does not hold the first message', async (t) => {
  const roam = new FakeRoam();
  const { enter, see } = await start(t, roam);
  await enter('/name Maps');
  roam.hold = async (what) => {
    if (what === 'name') throw Error('You cannot rename this session.');
  };
  await enter('hello');
  await until('the message is sent', () => roam.submitted.length);
  await see(/You cannot rename this session\./);
});

test('a level chosen offline stays, and Roam has it before the next message', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('s1');
  const { enter, key, see } = await start(t, roam, { session: 's1' });
  const { discover } = roam;
  const back = gate();
  roam.discover = async (signal) => {
    await back.promise;
    return discover(signal);
  };
  roam.drop();
  await see(/Reconnecting to Pi Roam/);
  key(press.shiftTab);
  await see(/low/);
  let sentWith: string | undefined;
  roam.hold = async (what) => {
    if (what === 'submit') sentWith = session.model?.thinking;
  };
  back.open();
  await until('Roam has the level', () => session.model?.thinking === 'low');
  await enter('hello');
  await until('the message is sent', () => roam.submitted.length);
  assert.equal(sentWith, 'low');
});

const told = () => {
  const errors: string[] = [];
  return { errors, changed() {}, error: (text: string) => void errors.push(text) };
};

async function linked(roam: FakeRoam) {
  const link = new Link('http://roam', roam);
  await link.open();
  return link;
}

const changes: [Partial<Settings>, (roam: FakeRoam) => unknown, unknown][] = [
  [
    { model: { key: 'a/opus', thinking: 'high' } },
    ({ sessions }) => sessions[0].model,
    { provider: 'a', model: 'opus', thinking: 'high' },
  ],
  [{ autoCompact: false }, ({ sessions }) => sessions[0].compaction, { enabled: false }],
  [{ folders: ['/work/api'] }, ({ folders }) => parseFolders(folders.get('made1') ?? ''), ['/work/api']],
  [{ name: 'Maps' }, ({ sessions }) => sessions[0].name, 'Maps'],
];
for (const [change, has, wanted] of changes)
  test(`Roam gets ${Object.keys(change)} chosen before, during and after it makes the session`, async (t) => {
    for (const when of ['before', 'during', 'after']) {
      const roam = new FakeRoam();
      const link = await linked(roam);
      t.after(() => link.close());
      const said = told();
      const settings = new SessionSettings(link, said, { details: await draftScratch(link.client) });
      const reading = gate();
      if (when === 'before') await settings.choose(change);
      roam.hold = async (what) => (what === 'detail' ? reading.promise : undefined);
      const making = settings.make();
      await until('the session exists', () => roam.sessions.length);
      if (when === 'during') await settings.choose(change);
      reading.open();
      await making;
      if (when === 'after') assert.equal(await settings.choose(change), true);
      await settings.settle();
      assert.deepEqual(has(roam), wanted, when);
      await settings.refresh();
      const { model, thinking, autoCompact } = settings.details;
      const now = { model: { key: model, thinking }, autoCompact, folders: await settings.folders(), name: settings.name };
      assert.deepEqual({ ...now, ...change }, now, when);
      assert.deepEqual(said.errors, []);
    }
  });

test('a change waiting for one Roam never goes to another', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1');
  const link = await linked(roam);
  t.after(() => link.close());
  const [session] = await listSessions(link.client);
  const said = told();
  const settings = new SessionSettings(link, said, { session, details: await detail(link.client, session.id) });
  roam.hold = async (what) => (what === 'model' ? roam.drop() : undefined);
  await settings.choose({ model: { key: 'a/opus', thinking: 'low' } });
  const other = new FakeRoam();
  const theirs = other.add('s1');
  other.discover = async () => 'http://other';
  await link.move(other, async () => ({ cancelled: false }));
  await settings.settle();
  assert.equal(theirs.model, undefined);
  assert.deepEqual(said.errors, []);
});
