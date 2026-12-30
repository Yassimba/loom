import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { run } from '../src/app.ts';
import { prefer, preferences } from '../src/roam/preferences.ts';
import { press } from './panel.ts';
import { FakeRoam, gate, here, home, start } from './fake-roam.ts';

test('Loom’s commands say what they need: on a draft, and without Roam', async (t) => {
  const roam = new FakeRoam();
  const { enter, see, type, key } = await start(t, roam);
  for (const name of ['archive', 'agents', 'resume']) {
    await enter('/' + name);
    await see(/No sessions? yet/);
    await enter('/help');
  }
  assert.equal(roam.sessions.length, 0, 'looking around makes nothing');
  await enter('/nonsense');
  await see(/Unknown command: \/nonsense/);
  key(press.ctrlC);
  await enter('/share');
  await see(/Open Pi Roam to share a session/);
  await type('/shar');
  await delay(100);
  key(press.escape);
  roam.discover = () => new Promise(() => {});
  roam.drop();
  await see(/Reconnecting to Pi Roam/);
  for (const name of ['resume', 'dirs', 'restore']) {
    await enter('/' + name);
    await see(/Cannot reach Pi Roam/);
  }
});

test('/autocompact shows, sets and clears the budget', async (t) => {
  const roam = new FakeRoam();
  const { enter, see } = await start(t, roam);
  await enter('/autocompact 400k');
  await see(/needs Loom’s Auto-compact budget/);
  roam.budget = { tokens: null };
  await enter('/autocompact');
  await see(/when it is almost full/);
  await enter('/autocompact 400k');
  await see(/every chat at 400,000 tokens/);
  assert.deepEqual(roam.budget, { tokens: 400_000 });
  await enter('/autocompact 5k');
  await see(/from 100k to 10m/);
  await enter('/autocompact default');
  await see(/when it is almost full/);
  assert.deepEqual(roam.budget, { tokens: null });
});

test('a dropped connection comes back to the same draft, with its skills', async (t) => {
  const roam = new FakeRoam();
  const loading = gate();
  roam.hold = async (what) => (what === 'skills' ? loading.promise : undefined);
  const { enter, see, read } = await start(t, roam);
  roam.drop();
  await see(/Reconnecting to Pi Roam/);
  roam.hold = async () => {};
  loading.open();
  for (let i = 0; i < 200 && roam.connects < 2; i++) await delay(10);
  await delay(50);
  await enter('/skill:blueprint this');
  await delay(100);
  assert.equal(roam.submitted.length, 1, 'the skill is known again\n' + read());
});

test('quitting while Loom looks for Roam gives up the search', async (t) => {
  const roam = new FakeRoam();
  const { enter, see } = await start(t, roam);
  let search: AbortSignal | undefined;
  roam.discover = (signal) => {
    search = signal;
    return new Promise(() => {});
  };
  roam.drop();
  await see(/Reconnecting to Pi Roam/);
  for (let i = 0; i < 200 && !search; i++) await delay(10);
  await enter('/quit');
  assert.equal(search?.aborted, true);
  assert.equal(roam.connects, 1);
});

test('folders and settings chosen before the first message survive a connection lost while it is sent', async (t) => {
  const roam = new FakeRoam();
  const { enter, see, key } = await start(t, roam);
  await enter('/add-dir /work/backend');
  await see(/Add \/work\/backend for/);
  key(press.enter);
  await see(/Added \/work\/backend · This session/);
  roam.hold = async (what) => {
    if (what === 'folders') roam.drop();
  };
  await enter('hello');
  roam.hold = async () => {};
  for (let i = 0; i < 300 && !roam.folders.size; i++) await delay(10);
  await delay(50);
  assert.match(roam.folders.get('made1') ?? '', /\/work\/backend/);
  await enter('hello');
  assert.equal(roam.sessions.length, 1, 'the second try uses the session the first one made');
  assert.deepEqual(
    roam.submitted.map(({ to }) => to),
    ['made1'],
  );
});

test('/add-dir asks whether a folder is for the session or its whole project', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1');
  const { enter, see, key } = await start(t, roam, { session: 's1' });
  const kept = (place: string) => roam.folders.get(place)?.split('\n')[1];
  await enter('/add-dir /work/api');
  await see(/Add \/work\/api for[^]*This session[^]*Every session in loom/);
  key(press.escape);
  await delay(20);
  assert.equal(roam.folders.size, 0, 'Escape adds nothing');

  await enter('/add-dir /work/api');
  await see(/Add \/work\/api for/);
  key(press.enter);
  await see(/Added \/work\/api · This session/);
  assert.equal(kept('s1'), '["/work/api"]');
  assert.equal(kept('project'), undefined);

  await enter('/add-dir /work/api');
  await see(/This session \(already added\)/);
  key(press.down);
  key(press.enter);
  await see(/Added \/work\/api · Every session in loom/);
  assert.equal(kept('project'), '["/work/api"]');
  assert.equal(kept('s1'), undefined, 'it moved to the project');
  await enter('/add-dir /work/api');
  await see(/Already in context: \/work\/api/);

  await enter('/add-dir /work/web');
  await see(/Add \/work\/web for/);
  key(press.enter);
  await see(/Added \/work\/web · This session/);
  await enter('/dirs');
  await see(/This session: \/work\/web · Every session in loom: \/work\/api/);
  await enter('/rm-dir api');
  await see(/Removed \/work\/api · Every session in loom/);
  assert.equal(kept('project'), undefined);
  assert.equal(kept('s1'), '["/work/web"]');
});

test('a new session can add a folder for its whole project before its first message', async (t) => {
  const roam = new FakeRoam();
  const { enter, see, key } = await start(t, roam);
  await enter('/add-dir /work/api');
  await see(/Add \/work\/api for/);
  key(press.down);
  key(press.enter);
  await see(/Added \/work\/api · Every session in loom/);
  assert.match(roam.folders.get('project') ?? '', /\/work\/api/);
  assert.equal(roam.sessions.length, 0);
});

test('/add-dir does not ask in a project whose folders you may not change', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1');
  roam.readOnly.add('project');
  const { enter, see } = await start(t, roam, { session: 's1' });
  await enter('/add-dir /work/api');
  await see(/Added \/work\/api · This session/);
  assert.match(roam.folders.get('s1') ?? '', /\/work\/api/);
});

test('a retry while the reconnect finishes a new session joins it', async (t) => {
  const roam = new FakeRoam();
  const { enter, see, key } = await start(t, roam);
  await enter('/add-dir /work/backend');
  await see(/Add \/work\/backend for/);
  key(press.enter);
  await see(/Added \/work\/backend · This session/);
  let drops = 1;
  let saves = 0;
  const saving = gate();
  roam.hold = async (what) => {
    if (what !== 'folders') return;
    if (drops-- > 0) return roam.drop();
    saves++;
    await saving.promise;
  };
  await enter('hello');
  for (let i = 0; i < 300 && !saves; i++) await delay(10);
  await enter('hello');
  saving.open();
  await delay(100);
  assert.equal(saves, 1, 'its folders are written once');
  assert.deepEqual(
    roam.submitted.map(({ to }) => to),
    ['made1'],
  );
});

test('Archive anyway archives, also when the run ends and names the session meanwhile', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('s1', 'New session', true);
  const { enter, see, key } = await start(t, roam, { session: 's1' });
  await enter('/archive');
  await see(/Archive anyway/);
  session.busy = false;
  session.name = 'Named by Roam';
  roam.view('s1').changed();
  await delay(30);
  key(press.enter);
  await see(/Archived “Named by Roam”/);
  assert.equal(session.archived, true);
  await enter('/restore');
  await see(/Enter restores one[\s\S]*Named by Roam/);
  key(press.ctrlR);
  await see(/Rename Session/);
  key(press.enter);
  await see(/Restore the session first/);
  key(press.enter);
  for (let i = 0; i < 100 && session.archived; i++) await delay(10);
  assert.equal(session.archived, false);
});

test('a slow archive in the picker cannot close the panel opened after it', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1', 'First');
  roam.add('s2', 'Second');
  const { enter, see, key, read } = await start(t, roam, { session: 's1' });
  const archiving = gate();
  roam.hold = async (what) => (what === 'archive' ? archiving.promise : undefined);
  await enter('/resume');
  await see(/Resume Session/);
  key(press.ctrlD);
  key(press.enter);
  await delay(10);
  key(press.escape);
  await delay(10);
  await enter('/model');
  await see(/Only showing|These are the models/);
  archiving.open();
  await delay(30);
  assert.match(read(), /These are the models/);
  key(press.escape);
  await delay(20);
  await enter('still works');
  assert.equal(roam.submitted.length, 1, read());
});

test('what a stop gives back goes to the conversation it was for', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1', 'First', true);
  roam.add('s2', 'Second');
  const { enter, see, key, read } = await start(t, roam, { session: 's1' });
  const stopping = gate();
  roam.hold = async (what) => (what === 'abort' ? stopping.promise : undefined);
  key(press.escape);
  await enter('/resume');
  await see(/Resume Session/);
  await delay(20);
  await enterRow(key, 'Second');
  await see(/loom.*• Second/);
  stopping.open();
  await delay(30);
  assert.doesNotMatch(read(), /queued words/);
  await enter('/resume');
  await see(/Resume Session/);
  await enterRow(key, 'First');
  await see(/queued words/);
});
async function enterRow(key: (data: string) => void, name: string) {
  for (const char of name) key(char);
  await delay(20);
  key(press.enter);
  await delay(30);
}

test('a message Roam took is sent anew when it is said again; one it never confirmed is not', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('s1', 'First');
  const { enter, see } = await start(t, roam, { session: 's1' });
  const reconnected = async (times: number) => {
    for (let i = 0; i < 300 && roam.connects < times; i++) await delay(10);
    await delay(50);
  };
  roam.hold = async (what) => {
    if (what === 'submit') roam.drop();
  };
  await enter('continue');
  await reconnected(2);
  await enter('continue');
  await reconnected(3);
  session.said.push('continue');
  roam.view('s1').changed();
  await see(/continue/);
  roam.hold = async () => {};
  await enter('continue');
  const ids = roam.submitted.map(({ requestId }) => requestId);
  assert.equal(ids.length, 3);
  assert.equal(ids[0], ids[1], 'a retry carries the same id');
  assert.notEqual(ids[1], ids[2], 'the words are on screen, so saying them again is a new message');
});

test('/new works after the session was archived elsewhere', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('s1', 'First');
  const { enter, read } = await start(t, roam, { session: 's1' });
  session.archived = true;
  await enter('/new');
  await delay(30);
  assert.doesNotMatch(read(), /• First|Cannot find/);
  await enter('fresh start');
  assert.deepEqual(
    roam.submitted.map(({ to }) => to),
    ['made2'],
  );
});

test('@ in a session whose files cannot be searched leaves Loom running', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1', 'First');
  roam.machine = 'elsewhere';
  const { type, enter } = await start(t, roam, { session: 's1' });
  await type('@a');
  await delay(300);
  await enter('fine');
  assert.equal(roam.submitted.length, 1);
});

test('a subagent opens in place of the main conversation, hears what is typed, and Escape goes back', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('s1', 'First');
  session.said.push('the main question');
  const { enter, see, key, read } = await start(t, roam, { session: 's1' });
  assert.doesNotMatch(read(), /for agents/);
  session.subagents.push({ conversation: '7', name: 'scout', busy: true, said: ['look around'] });
  roam.subagentsChanged(session);
  await see(/● Agents[^]*scout[^]*thinking…[^]*● main[^]*○ scout/);

  key('\x1b[B');
  key('\x1b[B');
  key(press.enter);
  await see(/look around[^]*● scout/);
  assert.doesNotMatch(read(), /the main question/);
  await enter('also look here');
  assert.deepEqual(
    roam.submitted.map(({ to }) => to),
    ['s1:7'],
  );

  roam.drop();
  for (let i = 0; i < 300 && roam.connects < 2; i++) await delay(10);
  await see(/look around[^]*● scout/);

  key(press.escape);
  await see(/the main question[^]*● main/);
  assert.equal(session.subagents[0].busy, true, 'going back does not stop it');
  key('\x1b[B');
  key('\x1b[B');
  key('x');
  key('x');
  await see(/Stopped scout/);
  assert.equal(session.subagents[0].busy, false);
  roam.subagentsChanged(session);
  await see(/✓ scout/);

  await enter('/agents');
  await see(/Subagents[^]*scout · answered/);
  key(press.escape);
  await delay(20);
  await enter('/new');
  await delay(30);
  assert.doesNotMatch(read(), /scout/, 'another session has its own');
});

test('the footer and /session count what every agent of the session cost', async (t) => {
  const roam = new FakeRoam();
  roam.add('s1', 'First');
  const { see, enter } = await start(t, roam, { session: 's1' });
  await see(/\$3\.500/);
  await enter('/session');
  await see(/Cost\s+Total: \$3\.500/);
});

test(
  'herdr sees Loom, its session and when the agent works',
  { skip: process.platform === 'win32' },
  async (t) => {
    const bin = join(home, 'herdr');
    const log = join(home, 'herdr.log');
    writeFileSync(log, '');
    writeFileSync(bin, `#!/bin/sh\necho "$@" >> '${log}'\n`, { mode: 0o700 });
    Object.assign(process.env, { HERDR_ENV: '1', HERDR_PANE_ID: 'w1:p1', HERDR_BIN_PATH: bin });
    t.after(() => delete process.env.HERDR_ENV);
    const said = () =>
      readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((each) =>
          each.replace(/^pane (\S+) w1:p1 --source yassimba:loom --agent loom --seq \d+ ?/, '$1 '),
        );
    const told = async (what: string) => {
      for (let i = 0; i < 300 && said().at(-1) !== what; i++) await delay(10);
      assert.equal(said().at(-1), what, said().join('\n'));
    };
    const state = (what: string, id: string) =>
      `report-agent --state ${what} --agent-session-id ${id} -- loom --session ${id}`;

    const roam = new FakeRoam();
    const first = roam.add('s1');
    first.subagents.push({ conversation: '2', name: 'scout', busy: true, said: ['look'] });
    const { enter, key, see } = await start(t, roam, { session: 's1' });
    await told(state('idle', 's1'));
    first.busy = true;
    first.runs!.changed();
    await told(state('working', 's1'));

    const before = said().length;
    key(press.down);
    key(press.down);
    key(press.enter);
    await see(/look[^]*● scout/);
    roam.drop();
    await see(/Reconnecting to Pi Roam/);
    for (let i = 0; i < 300 && roam.connects < 2; i++) await delay(10);
    await delay(100);
    assert.equal(said().length, before, said().join('\n'));

    first.busy = false;
    first.runs!.changed();
    await told(state('idle', 's1'));
    await enter('/new');
    await told('report-agent --state idle -- loom');
    await enter('/quit');
    await told('release-agent ');
  },
);

test('a folder without a project starts a chat at once, and /project moves it into one', async (t) => {
  const roam = new FakeRoam();
  roam.projects = {};
  const { enter, see, read } = await start(t, roam);
  await see(/No project · \/project makes one/);
  await enter('hello');
  await delay(50);
  assert.deepEqual(
    roam.submitted.map(({ to }) => to),
    ['made1'],
  );
  assert.equal(roam.sessions[0].parent, 'global');
  await enter('/project Mine');
  await see(/In project Mine/);
  assert.deepEqual(roam.projects, { made: { name: 'Mine', folder: here } });
  assert.equal(roam.sessions[0].parent, 'made');
  assert.doesNotMatch(read(), /No project/);
  await enter('/project');
  await see(/Already in project Mine/);
});

test('/project before the first message puts the new session in the project', async (t) => {
  const roam = new FakeRoam();
  roam.projects = {};
  const { enter, see } = await start(t, roam);
  await enter('/project');
  await see(/In project tui/);
  assert.equal(roam.sessions.length, 0);
  await enter('hello');
  await delay(50);
  assert.equal(roam.sessions[0].parent, 'made');
});

test('--scratch leaves the project out, also inside its folder', async (t) => {
  const roam = new FakeRoam();
  const { enter, see } = await start(t, roam, { scratch: true });
  await see(/\/scratch[^]*No project · starts in a new empty folder/);
  await enter('/project');
  await see(/No session yet/);
  await enter('hello');
  await delay(50);
  assert.equal(roam.sessions[0].parent, 'global');
});

test('-r shows the sessions in a folder that two projects share', async (t) => {
  const roam = new FakeRoam();
  roam.projects.twin = { name: 'twin', folder: here };
  roam.add('one', 'From the twin').parent = 'twin';
  const { see } = await start(t, roam, { resume: true });
  await see(/From the twin/);
});

test('/exit leaves as /quit does', async (t) => {
  const { enter, exit } = await start(t, new FakeRoam());
  await enter('/exit');
  await delay(100);
  assert.deepEqual(
    exit.mock.calls.map((call) => call.arguments),
    [[0]],
  );
});

test('a newer Loom is told on screen, and stays there after a message and a command', async (t) => {
  const { see, enter } = await start(t, new FakeRoam(), { prompt: 'fix it' }, async () => '3.11.0');
  await enter('/help');
  await see(/Update Available\s+New version 3\.11\.0 is available\. Run loom update\s+Changelog: https:/);
});

test('! runs a command here and its output goes with the next message; !! keeps it from the agent', async (t) => {
  const roam = new FakeRoam();
  roam.add('one');
  const { enter, see } = await start(t, roam, { session: 'one' });
  await enter('!echo for the agent');
  await see(/for the agent\s+[^]*for the agent/);
  await delay(100);
  await enter('!!echo a secret');
  await see(/a secret\s+[^]*a secret/);
  await delay(100);
  await enter('what now');
  for (let i = 0; i < 100 && !roam.submitted.length; i++) await delay(10);
  const [output, words] = roam.submitted[0].parts as string[];
  assert.match(output, /echo for the agent[^]*for the agent/);
  assert.doesNotMatch(output, /secret/);
  assert.equal(words, 'what now');
  await enter('and now');
  for (let i = 0; i < 100 && roam.submitted.length < 2; i++) await delay(10);
  assert.deepEqual(roam.submitted[1].parts, ['and now'], 'once');
});

test('a message Roam refuses comes back to the editor, in front of what was typed since', async (t) => {
  const roam = new FakeRoam();
  roam.add('one');
  const refused = gate();
  roam.hold = async (what) => {
    if (what !== 'submit') return;
    await refused.promise;
    throw Error('Not now');
  };
  const { enter, see, type } = await start(t, roam, { session: 'one' });
  await enter('first words');
  await type('typed since');
  refused.open();
  await see(/Not now[^]*first words\s+typed since/);
});

test('/settings has the settings of the screen, and auto-compact goes to the session', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('one');
  const { enter, see, read, key } = await start(t, roam, { session: 'one' });
  await enter('/settings');
  await see(/Auto-compact/);
  for (const each of ['Steering mode', 'Transport', 'telemetry', 'Quiet startup'])
    assert.ok(!read().includes(each), each);
  key(press.enter);
  for (let i = 0; i < 100 && !session.compaction; i++) await delay(10);
  assert.deepEqual(session.compaction, { enabled: false });
});

test('a model chosen as the default starts the chats for which Roam names none', async (t) => {
  const roam = new FakeRoam();
  const { enter, see, key } = await start(t, roam);
  await enter('/model');
  await see(/These are the models this session may use/);
  key('\x13');
  await see(/Default model: anthropic\/opus/);
  assert.deepEqual(preferences().model, 'a/opus');
});

test('without Roam nothing a person does ends Loom, also while the agent worked', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('one', 'one', true);
  const { enter, see, key, type } = await start(t, roam, { session: 'one' });
  await see(/Working/);
  roam.discover = () => new Promise(() => {});
  roam.drop();
  await see(/Reconnecting to Pi Roam/);
  await enter('said offline');
  await see(/Cannot reach Pi Roam[^]*said offline/);
  key(press.ctrlU);
  await type('later');
  key('\x1b\r');
  await see(/Cannot reach Pi Roam[^]*later/);
  key(press.ctrlU);
  await enter('/settings');
  await see(/Auto-compact/);
  key(press.enter);
  await delay(50);
  key(press.escape);
  await enter('/name Other');
  await type('@no');
  key(press.shiftTab);
  key(press.escape);
  await enter('/compact');
  await enter('/tree');
  await enter('/new');
  await enter('/reload');
  await enter('/hotkeys');
  await see(/Keyboard Shortcuts/);
  assert.equal(session.compaction, undefined);
});

test('a session that is not there ends Loom before it draws, and lets go of Roam', async (t) => {
  const roam = new FakeRoam();
  let closed = 0;
  const { connect } = roam;
  roam.connect = async (...at) => {
    const client = (await connect.apply(roam, at)) as { close(): void };
    const { close } = client;
    return { ...client, close: () => (closed++, close()) } as never;
  };
  t.mock.method(process, 'exit', (() => {}) as never);
  await assert.rejects(run('http://roam', { prompt: '', session: 'gone' }, roam), /Session not found/);
  assert.equal(closed, 1);
});

test('without a model the footer names none, and a new chat takes the model of the last', async (t) => {
  prefer({ model: undefined });
  const roam = new FakeRoam();
  roam.model = null;
  const { enter, see, read } = await start(t, roam);
  await see(/No model · \/model chooses one/);
  assert.doesNotMatch(read(), /opus/);
  await enter('/model opus');
  await see(/Model: opus/);
  await delay(50);
  assert.doesNotMatch(read(), /No model/);
  await enter('hello');
  for (let i = 0; i < 100 && !roam.submitted.length; i++) await delay(10);
  await enter('/new');
  await see(/New session started/);
  await see(/opus/);
  assert.doesNotMatch(read(), /No model/);
});

test('/add-dir says in words that a folder is not there', async (t) => {
  const roam = new FakeRoam();
  roam.noFolder = 'files: ENOENT: no such file or directory, realpath';
  const { enter, see } = await start(t, roam);
  await enter('/add-dir ~/nope');
  await see(/There is no folder ~\/nope/);
});

test('/reload also works before a model is chosen', async (t) => {
  prefer({ model: undefined });
  const roam = new FakeRoam();
  roam.model = null;
  const { enter, see, read } = await start(t, roam);
  await enter('/reload');
  await see(/Reloaded/);
  assert.doesNotMatch(read(), /failed/);
  await see(/No model · \/model chooses one/);
});

test('a summary comes below the chat, which stays on screen, also when it is opened again', async (t) => {
  const roam = new FakeRoam();
  const session = roam.add('one');
  session.said.push('long ago');
  const { see, enter } = await start(t, roam, { session: 'one' });
  await see(/long ago/);
  session.summary = 'What mattered.';
  roam.view('one').changed();
  await see(/long ago[^]*Compacted from/);
  await enter('/reload');
  await see(/long ago[^]*Compacted from/);
});

test('a session archived elsewhere says so, and Loom does not take Roam for gone', async (t) => {
  const roam = new FakeRoam();
  roam.add('one');
  const { see, enter, read } = await start(t, roam, { session: 'one' });
  roam.gone = true;
  roam.view('one').fail(Error('no access to this session'));
  await see(/This session is closed: no access to this session/);
  await enter('hello');
  await see(/This session is closed[^]*\/resume[^]*hello/);
  assert.doesNotMatch(read(), /Reconnecting|Cannot reach/);
  assert.equal(roam.connects, 1);
  await enter('/new');
  await see(/New session started/);
});

test('! in a scratch chat runs in its folder once it has one', async (t) => {
  const roam = new FakeRoam();
  const { see, enter } = await start(t, roam, { scratch: true });
  await enter('!pwd');
  await see(/has no folder yet/);
  await enter('hello');
  for (let i = 0; i < 100 && !roam.submitted.length; i++) await delay(10);
  await delay(50);
  await enter('!pwd');
  // Only its name: the shell on Windows writes D:\a as /d/a.
  await see(new RegExp(`\\$ pwd\\s+/\\S*/${basename(here)}\\s`));
});
