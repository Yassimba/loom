import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { TuiMainScreen } from '@earendil-works/pi-tui';
import { setTimeout as delay } from 'node:timers/promises';
import { home, FakeRoam, start } from './fake-roam.ts';
import { press } from './panel.ts';

const own = join(home, 'loom-extensions');
const plugins = join(home, 'plugins');
test.beforeEach(() => {
  rmSync(own, { recursive: true, force: true });
  rmSync(plugins, { recursive: true, force: true });
});
function put(path: string, body: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `export default function (pi) {\n${body}\n}`);
}
const row = (plugin: string, on = true) => ({ root: plugins, plugin, switch: { kind: 'free', on } });

test('a Pi Roam plugin that is on brings its terminal part, and one that is off does not', async (t) => {
  put(
    join(plugins, 'polls/tui.ts'),
    `
    pi.registerCommand('polls', { description: 'Open the polls', async handler(argument, ctx) {
      const thing = await ctx.roam.host.get({ name: 'acme.polls.poll' }, {}, ctx.roam.context);
      ctx.ui.notify(\`\${thing.question} \${argument} \${ctx.roam.session ?? 'draft'}\`);
    } });`,
  );
  put(join(plugins, 'dark/tui.ts'), `pi.registerCommand('dark', { async handler() {} });`);
  const roam = new FakeRoam();
  roam.plugins = [row('polls'), row('dark', false), row('without-terminal')];
  roam.objects['acme.polls.poll'] = { question: 'Lunch?' };
  roam.add('one');
  const { enter, see } = await start(t, roam);
  await enter('/help');
  await see(/\/polls.*Open the polls/);
  await enter('/polls today');
  await see(/Lunch\? today draft/);
  await enter('/dark');
  await see(/Unknown command/);
});

test('the person’s own extensions draw, ask, and follow the session', async (t) => {
  put(
    join(own, 'mine.ts'),
    `
    pi.on('session_start', (event, ctx) => {
      ctx.ui.setWidget('mine', ['widget ' + event.reason]);
      ctx.ui.setStatus('mine', 'status here');
    });
    pi.on('agent_settled', (_event, ctx) => ctx.ui.notify('the agent is done'));
    pi.registerMarkdownTransformer((text) => text.replace('raw words', 'nicer words'));
    pi.registerShortcut('alt+j', { handler: (ctx) => ctx.ui.setEditorText('from a shortcut') });
    pi.registerCommand('ask', { async handler(_argument, ctx) {
      const colour = await ctx.ui.select('Which colour?', ['red', 'blue']);
      const sure = await ctx.ui.confirm('Sure?', colour);
      if (sure) pi.sendUserMessage('I like ' + colour);
    } });`,
  );
  const roam = new FakeRoam();
  const session = roam.add('one');
  session.said.push('raw words');
  const { enter, see, key, read } = await start(t, roam, { session: 'one' });
  await see(/widget startup/);
  await see(/status here/);
  await see(/nicer words/);
  key('\x1bj');
  await see(/from a shortcut/);
  await enter('/ask');
  await see(/Which colour\?/);
  key(press.down);
  key(press.enter);
  await see(/Sure\?/);
  key(press.enter);
  for (let i = 0; i < 100 && !roam.submitted.length; i++) await delay(10);
  assert.deepEqual(roam.submitted.at(-1)?.parts, ['I like blue']);
  session.busy = true;
  session.runs!.changed();
  session.busy = false;
  session.runs!.changed();
  await see(/the agent is done/);
  await enter('/new');
  await see(/widget new/);
  assert.doesNotMatch(read(), /widget startup/);
});

test('/reload loads an extension again, and says what cannot work here', async (t) => {
  put(
    join(own, 'greet/index.ts'),
    `
    pi.registerCommand('greet', { async handler(_argument, ctx) { ctx.ui.notify('hello'); } });`,
  );
  const { enter, see, read } = await start(t, new FakeRoam());
  await enter('/greet');
  await see(/hello/);
  put(
    join(own, 'greet/index.ts'),
    `
    pi.registerCommand('greet', { async handler(_argument, ctx) { ctx.ui.notify('goodbye'); } });
    pi.registerCommand('new', { async handler() {} });
    pi.registerCommand('note', { async handler() { pi.appendEntry('note', {}); } });
    pi.registerTool({ name: 'search', parameters: {}, async execute() {} });
    pi.on('before_provider_request', () => {});`,
  );
  put(join(own, 'broken.ts'), `throw Error('no good');`);
  await enter('/reload');
  await see(
    /greet: these belong to the agent and do nothing here\.[\s\S]*tool search,\s+before_provider_request/,
  );
  assert.match(read(), /broken: .*no good/);
  assert.match(read(), /greet: loom has its own \/new/);
  await enter('/greet');
  await see(/goodbye/);
  await enter('/note');
  await see(/pi\.appendEntry belongs to the agent/);
});

test('an extension’s dialog opens over another one and answers it', async (t) => {
  put(
    join(own, 'layers.ts'),
    `
    pi.registerCommand('layers', { async handler(_argument, ctx) {
      const answer = await ctx.ui.custom((_tui, _theme, _keys, done) => ({
        render: () => ['the lower one'], invalidate() {},
        async handleInput() { done(await ctx.ui.input('The upper one')); },
      }));
      ctx.ui.notify('answered ' + answer);
    } });`,
  );
  const { enter, see, key, type, read } = await start(t, new FakeRoam());
  await enter('/layers');
  await see(/the lower one/);
  key('x');
  await see(/The upper one/);
  await type('yes');
  key(press.enter);
  await see(/answered yes/);
  assert.doesNotMatch(read(), /the lower one/);
});

test('an extension knows a model by Pi’s name for it and can choose one', async (t) => {
  put(
    join(own, 'models.ts'),
    `
    pi.registerCommand('swap', { async handler(id, ctx) {
      const { provider } = ctx.model;
      const taken = await pi.setModel({ provider, id });
      ctx.ui.notify(provider + ' ' + ctx.model.id + ' ' + taken);
    } });`,
  );
  const { enter, see } = await start(t, new FakeRoam());
  await enter('/swap opus');
  await see(/anthropic opus true/);
  await enter('/swap none');
  await see(/anthropic opus false/);
});

test('the first message of a new chat keeps what extensions drew', async (t) => {
  put(
    join(own, 'log.ts'),
    `
    const seen = (globalThis.seen ??= []);
    pi.on('session_start', (event) => { seen.push('start ' + event.reason); });
    pi.on('session_shutdown', (event, ctx) => { seen.push('end ' + event.reason + ' ' + pi.getSessionName() + ' ' + ctx.sessionManager.getSessionId()); });
    pi.registerCommand('draw', { async handler(_, ctx) { ctx.ui.setWidget('w', ['still here']); } });`,
  );
  const seen = () => (globalThis as unknown as { seen: string[] }).seen;
  const roam = new FakeRoam();
  const { enter, see, read } = await start(t, roam);
  await see(/No project|loom/);
  for (let i = 0; i < 100 && !seen()?.length; i++) await delay(10);
  await enter('/draw');
  await see(/still here/);
  await enter('first words');
  for (let i = 0; i < 100 && !roam.submitted.length; i++) await delay(10);
  await delay(100);
  assert.match(read(), /still here/);
  assert.deepEqual(seen(), ['start startup']);
  await enter('/new');
  await delay(100);
  // Roam has not named the chat yet.
  const [{ id }] = roam.sessions;
  assert.deepEqual(seen(), ['start startup', `end new undefined ${id}`, 'start new']);
});

test('an overlay gets every key until it closes', async (t) => {
  put(
    join(own, 'over.ts'),
    `
    pi.registerCommand('over', { async handler(_, ctx) {
      const got = [];
      await ctx.ui.custom((tui, _theme, _keys, done) => ({
        render: () => ['overlay got ' + got.join(' ') + ' end'], invalidate() {},
        handleInput(data) { got.push(data.charCodeAt(0)); tui.requestRender(); if (data === 'q') done(); },
      }), { overlay: true });
      ctx.ui.notify('closed after ' + got.join(' '));
    } });`,
  );
  const { enter, see, key, type } = await start(t, new FakeRoam());
  await enter('/over');
  await delay(30);
  for (const each of [press.ctrlC, press.ctrlC, press.ctrlL, '\x0f', press.escape, 'q']) key(each);
  await see(/closed after 3 3 12 15 27 113/);
  await type('typing again');
  await see(/typing again/);
});

test('an extension that breaks while loom runs does not end it', async (t) => {
  // The test runner fails a test at an error that Loom is about to take.
  for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
    const ofRunner = process.listeners(event as 'uncaughtException');
    process.removeAllListeners(event);
    t.after(() => ofRunner.forEach((each) => process.on(event as 'uncaughtException', each)));
  }
  put(
    join(own, 'breaks.ts'),
    `
    pi.on('session_start', (_, ctx) => ctx.ui.setWidget('bad', () => ({ render() { throw Error('cannot draw'); }, invalidate() {} })));
    pi.registerCommand('later', { async handler() { setTimeout(() => { throw Error('timer broke'); }, 1); } });
    pi.registerCommand('promise', { async handler() { void Promise.reject(Error('promise broke')); } });
    pi.registerCommand('stuck', { async handler(_, ctx) {
      await ctx.ui.custom(() => ({ render: () => ['press a key'], invalidate() {}, handleInput() { pi.appendEntry('x'); } }));
    } });`,
  );
  const { enter, see, key, read } = await start(t, new FakeRoam());
  await see(/cannot draw/);
  await enter('/later');
  await see(/timer broke/);
  await enter('/promise');
  await see(/promise broke/);
  await enter('/stuck');
  await see(/press a key/);
  key('x');
  await see(/pi\.appendEntry belongs to the agent/);
  assert.doesNotMatch(read(), /press a key/);
  await enter('/hotkeys');
  await see(/Keyboard Shortcuts/);
});

test('messages an extension sends in a row all arrive, also from a new session', async (t) => {
  put(
    join(own, 'many.ts'),
    `
    pi.registerCommand('many', { async handler() { for (const each of ['one', 'two', 'three']) pi.sendUserMessage(each); } });
    pi.registerCommand('fresh', { async handler(_, ctx) {
      await ctx.newSession({ withSession: async (next) => { next.ui.notify('with session'); await next.sendUserMessage('four'); } });
    } });
    pi.registerShortcut('alt+k', { description: 'Do the thing', handler() {} });`,
  );
  const roam = new FakeRoam();
  const { enter, see } = await start(t, roam);
  await enter('/many');
  const sent = () => roam.submitted.map(({ parts }) => parts[0]);
  for (let i = 0; i < 200 && sent().length < 3; i++) await delay(10);
  assert.deepEqual(sent(), ['one', 'two', 'three']);
  await enter('/fresh');
  for (let i = 0; i < 200 && sent().length < 4; i++) await delay(10);
  assert.equal(sent()[3], 'four');
  assert.equal(new Set(roam.submitted.map(({ to }) => to)).size, 2);
  await enter('/hotkeys');
  await see(/alt\+k.*Do the thing/);
});

test('a plugin is named by its title, and one that never finishes loading holds up nobody', async (t) => {
  put(join(plugins, 'dir-x1/tui.ts'), `return new Promise(() => {});`);
  put(
    join(own, 'fine.ts'),
    `pi.registerCommand('fine', { async handler(_, ctx) { ctx.ui.notify('all fine'); } });`,
  );
  const roam = new FakeRoam();
  roam.plugins = [{ ...row('dir-x1'), manifest: { title: 'Lunch polls' } }];
  const { enter, see } = await start(t, roam);
  await delay(5200);
  await see(/Lunch polls: .*did not finish loading/);
  await enter('/fine');
  await see(/all fine/);
});

/** Takes over from the test runner, which fails a test at an error that Loom is about to take. */
function letErrorsBe(t: test.TestContext) {
  for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
    const ofRunner = process.listeners(event as 'uncaughtException');
    process.removeAllListeners(event);
    t.after(() => ofRunner.forEach((each) => process.on(event as 'uncaughtException', each)));
  }
}

test('what an extension says at the start of a session stays on screen', async (t) => {
  put(
    join(own, 'says.ts'),
    `pi.on('session_start', (event, ctx) => ctx.ui.notify('hello at ' + event.reason));`,
  );
  const roam = new FakeRoam();
  roam.add('one');
  const { enter, see, key } = await start(t, roam, { session: 'one' });
  await delay(300);
  await enter('/reload');
  await see(/hello at reload/);
  await enter('/new');
  await see(/hello at new/);
  await enter('/resume');
  await delay(50);
  key(press.enter);
  await see(/hello at resume/);
  await delay(100);
  await see(/hello at resume/);
});

test('no way of breaking takes the keys or the way out', async (t) => {
  letErrorsBe(t);
  put(
    join(own, 'worse.ts'),
    `
    const { spawn } = process.getBuiltinModule('node:child_process');
    pi.on('session_start', (_, ctx) => {
      ctx.ui.setWidget('nothing', () => ({ render() {}, invalidate() {} }));
      ctx.ui.setWidget('leaves', () => ({ render: () => ['drawn'], invalidate() {}, dispose() { throw Error('will not go'); } }));
    });
    pi.registerCommand('text', { async handler() { setTimeout(() => { throw 'only text'; }, 1); } });
    pi.registerCommand('program', { async handler() { spawn('no-such-program-here'); } });
    pi.registerCommand('keys', { async handler(_, ctx) { ctx.ui.onTerminalInput(() => { throw Error('bad listener'); }); } });`,
  );
  const { enter, see, type } = await start(t, new FakeRoam());
  await see(/drawn/);
  await enter('/text');
  await see(/only text/);
  await enter('/program');
  await see(/no-such-program-here/);
  await enter('/keys');
  await type('a');
  await see(/worse: bad listener|bad listener/);
  await type('bc still typing');
  await see(/abc still typing/);
  const stop = t.mock.method(TuiMainScreen.prototype, 'stop');
  await enter('/quit');
  assert.equal(stop.mock.callCount(), 1);
});

test('what an extension asks in a row happens in that order', async (t) => {
  put(
    join(own, 'row.ts'),
    `
    pi.registerCommand('row', { async handler(_, ctx) {
      pi.sendUserMessage('slow'); ctx.abort();
    } });
    pi.registerCommand('wait', { async handler(_, ctx) {
      pi.sendUserMessage('work'); await ctx.waitForIdle(); ctx.ui.notify('idle now');
    } });`,
  );
  const roam = new FakeRoam();
  const session = roam.add('one');
  const { enter, see, read } = await start(t, roam, { session: 'one' });
  const order: string[] = [];
  roam.hold = async (what) => {
    if (what === 'submit') await delay(50);
    if (what === 'submit' || what === 'abort') order.push(what);
  };
  await enter('/row');
  await delay(300);
  assert.deepEqual(order, ['submit', 'abort']);
  await enter('/wait');
  await delay(200);
  assert.doesNotMatch(read(), /idle now/);
  session.busy = true;
  session.runs!.changed();
  await delay(50);
  assert.doesNotMatch(read(), /idle now/);
  session.busy = false;
  session.runs!.changed();
  await see(/idle now/);
});

test('typing shows after a session changed under an open overlay', async (t) => {
  put(
    join(own, 'under.ts'),
    `
    pi.registerCommand('under', { async handler(_, ctx) {
      setTimeout(() => ctx.newSession(), 30);
      await ctx.ui.custom(() => ({ render: () => ['the overlay'], invalidate() {}, handleInput() {} }), { overlay: true });
    } });`,
  );
  const roam = new FakeRoam();
  roam.add('one');
  const { enter, see, type } = await start(t, roam, { session: 'one' });
  await enter('/under');
  await delay(300);
  await type('can you see me');
  await see(/can you see me/);
});

test('a reload while the agent works tells that it works, and only then that it is done', async (t) => {
  put(
    join(own, 'told.ts'),
    `
    const told = (globalThis.told ??= []);
    for (const event of ['session_start', 'session_shutdown', 'agent_start', 'agent_settled']) pi.on(event, () => { told.push(event); });`,
  );
  const roam = new FakeRoam();
  const session = roam.add('one', 'one', true);
  const { enter } = await start(t, roam, { session: 'one' });
  await delay(300);
  const { told } = globalThis as unknown as { told: string[] };
  assert.deepEqual(told.splice(0), ['session_start', 'agent_start']);
  await enter('/reload');
  await delay(300);
  assert.deepEqual(told.splice(0), ['session_shutdown', 'session_start', 'agent_start']);
  session.busy = false;
  session.runs!.changed();
  await delay(50);
  assert.deepEqual(told.splice(0), ['agent_settled']);
});

test('wrong values and broken completions harm nothing else', async (t) => {
  letErrorsBe(t);
  put(
    join(own, 'wrong.ts'),
    `
    pi.on('session_start', (_, ctx) => {
      ctx.ui.setStatus('n', 42); ctx.ui.setWidget('n', [43]);
      ctx.ui.addAutocompleteProvider((own) => ({ ...own, getSuggestions() { throw Error('no suggestions'); } }));
    });
    pi.registerCommand('args', { getArgumentCompletions() { throw Error('bad arguments'); }, async handler() { throw Error('bad command'); } });`,
  );
  const { type, see, key, enter } = await start(t, new FakeRoam());
  await see(/42/);
  await see(/43/);
  await type('/args ');
  await see(/wrong: bad arguments/);
  key(press.ctrlU);
  await type('/mod');
  await see(/scoped-models/);
  key(press.escape);
  await enter('/args');
  await see(/wrong: bad command/);
});

test('an extension that never finishes its goodbye does not hold up the next session', async (t) => {
  put(
    join(own, 'clings.ts'),
    `
    pi.on('session_start', (event, ctx) => ctx.ui.setWidget('c', ['began ' + event.reason]));
    pi.on('session_shutdown', () => new Promise(() => {}));`,
  );
  const roam = new FakeRoam();
  roam.add('one');
  const { enter, see } = await start(t, roam, { session: 'one' });
  await see(/began startup/);
  await enter('/new');
  await delay(2000);
  await see(/began new/);
});

test('an extension that breaks while it draws a message or a tool says so once', async (t) => {
  letErrorsBe(t);
  put(
    join(own, 'draws.ts'),
    `
    pi.registerMarkdownTransformer((text) => { if (text.includes('hello')) throw Error('no words'); return text; });
    pi.registerToolRenderer((_name, next) => ({ ...next(), renderCall: () => ({ render() { throw Error('no tool'); }, invalidate() {} }) }));`,
  );
  const roam = new FakeRoam();
  roam.add('one').said.push('hello there');
  const { see, enter, key } = await start(t, roam, { session: 'one' });
  await see(/hello there/);
  await see(/draws: no words/);
  await enter('/reload');
  await delay(100);
  await see(/hello there/);
  key(press.ctrlU);
});

test('a tool that an extension cannot draw is named, and the rest of the screen stays', async (t) => {
  letErrorsBe(t);
  put(
    join(own, 'tools.ts'),
    `
    pi.registerToolRenderer(() => ({ renderCall: () => ({ render() { throw Error('no tool'); }, invalidate() {} }) }));
    pi.registerCommand('hi', { async handler(_, ctx) { ctx.ui.setWidget('w', ['still drawn']); } });`,
  );
  const roam = new FakeRoam();
  roam.add('one').tool = 'bash';
  const { see, enter } = await start(t, roam, { session: 'one' });
  await see(/tools: no tool/);
  await enter('/hi');
  await see(/still drawn/);
});

test('/reload speaks of extensions only when there are some', async (t) => {
  const { see, enter, read } = await start(t, new FakeRoam());
  await enter('/reload');
  await see(/Reloaded keybindings\.json/);
  assert.doesNotMatch(read(), /extensions/i);
});

test('nonsense from an extension is an error, and never a screen without a way out', async (t) => {
  letErrorsBe(t);
  const screens: Record<string, string> = {
    nothing: `ctx.ui.custom(() => undefined)`,
    overnothing: `ctx.ui.custom(() => undefined, { overlay: true })`,
    norender: `ctx.ui.custom(() => ({ invalidate() {} }))`,
    onhandle: `ctx.ui.custom(() => ({ render: () => ['stuck here'], invalidate() {}, handleInput() {} }), { overlay: true, onHandle() { throw Error('no handle'); } })`,
    visible: `ctx.ui.custom(() => ({ render: () => ['stuck here'], invalidate() {}, handleInput() {} }), { overlay: true, overlayOptions: { visible() { throw Error('not visible'); } } })`,
    options: `ctx.ui.custom(() => ({ render: () => ['stuck here'], invalidate() {}, handleInput() {} }), { overlay: true, overlayOptions() { throw Error('no options'); } })`,
    working: `ctx.ui.setWorkingIndicator({ frames: 5 })`,
    widget: `ctx.ui.setWidget('w', () => ({}))`,
    header: `ctx.ui.setHeader(() => undefined)`,
  };
  put(
    join(own, 'odd.ts'),
    Object.entries(screens)
      .map(
        ([name, code]) => `pi.registerCommand('odd-${name}', { async handler(_, ctx) { await ${code}; } });`,
      )
      .join('\n'),
  );
  const { enter, see, read, type, key } = await start(t, new FakeRoam());
  await see(/odd|loom/);
  await delay(300);
  for (const name of Object.keys(screens)) {
    await enter(`/odd-${name}`);
    await see(/ odd: /);
    assert.doesNotMatch(read(), /stuck here/, name);
    await type(`free after ${name}`);
    await see(RegExp(`free after ${name}`));
    key(press.ctrlU);
    await enter('/session');
    await see(/No session yet/);
  }
});

test('a screen that takes no keys closes on Escape and on Ctrl+C', async (t) => {
  put(
    join(own, 'deaf.ts'),
    `
    pi.registerCommand('deaf', { async handler(how, ctx) {
      await ctx.ui.custom(() => ({ render: () => ['cannot hear'], invalidate() {} }), { overlay: how === 'over' });
      ctx.ui.notify('left ' + how);
    } });`,
  );
  const { enter, see, key } = await start(t, new FakeRoam());
  await delay(300);
  for (const how of ['over', 'panel'])
    for (const leave of [press.escape, press.ctrlC]) {
      await enter(`/deaf ${how}`);
      await see(/cannot hear/).catch(() => {});
      key(leave);
      await see(RegExp(`left ${how}`));
      await enter('/session');
      await see(/No session yet/);
    }
});

test('a completion that answers nonsense leaves the typing alone', async (t) => {
  letErrorsBe(t);
  put(
    join(own, 'fills.ts'),
    `
    pi.on('session_start', (_, ctx) => ctx.ui.addAutocompleteProvider(() => ({
      async getSuggestions() { throw Error('no suggestions'); }, applyCompletion() {} })));`,
  );
  const { see, type, key } = await start(t, new FakeRoam());
  await delay(300);
  await type('/setti');
  await see(/settings +Change/);
  key(press.tab);
  await see(/\/settings /);
});

test('each session gets its extensions fresh, and nothing of the last one reaches it', async (t) => {
  letErrorsBe(t);
  put(
    join(own, 'fresh.ts'),
    `
    let seen = 0;
    pi.on('session_start', (event, ctx) => {
      seen++;
      ctx.ui.setWidget('count', ['seen ' + seen + ' ' + event.reason]);
      if (event.reason === 'startup') setTimeout(() => ctx.ui.setWidget('old', ['from the old session']), 600);
    });
    pi.registerCommand('asks', { async handler(_, ctx) {
      ctx.ui.notify('answered ' + await ctx.ui.select('Pick one', ['a', 'b']));
    } });
    pi.registerCommand('leaves', { async handler(_, ctx) {
      setTimeout(() => ctx.newSession(), 30);
      ctx.ui.notify('answered ' + await ctx.ui.select('Pick one', ['a', 'b']));
    } });`,
  );
  const roam = new FakeRoam();
  roam.add('one');
  const { enter, see, read, key } = await start(t, roam, { session: 'one' });
  await see(/seen 1 startup/);
  await enter('/new');
  await see(/seen 1 new/);
  await delay(800);
  assert.doesNotMatch(read(), /old session|stale/);
  await enter('/asks');
  await see(/Pick one/);
  key(press.enter);
  await see(/answered a/);
  await enter('/resume');
  await delay(50);
  key(press.enter);
  await see(/seen 1 resume/);
  await enter('/leaves');
  await see(/Pick one/);
  await see(/seen 1 new/);
  await delay(100);
  assert.doesNotMatch(read(), /Pick one|answered undefined|stale/);
});

test('a timer that breaks while other extensions still load does not end loom', async (t) => {
  letErrorsBe(t);
  mkdirSync(own, { recursive: true });
  const early = `setTimeout(() => { throw Error('early timer'); }, 50);\nexport default () => {};`;
  writeFileSync(join(own, 'a-timer.ts'), early);
  const slow = `await new Promise((done) => setTimeout(done, 400));\nexport default () => {};`;
  writeFileSync(join(own, 'b-slow.ts'), slow);
  put(
    join(own, 'c-fine.ts'),
    `pi.registerCommand('fine', { async handler(_, ctx) { ctx.ui.notify('all fine'); } });`,
  );
  const { enter, see } = await start(t, new FakeRoam());
  await see(/a-timer: early timer/);
  await delay(500);
  await enter('/fine');
  await see(/all fine/);
});

test('three quick presses of Ctrl+C leave any screen of an extension', async (t) => {
  put(
    join(own, 'trap.ts'),
    `
    pi.registerCommand('trap', { async handler(how, ctx) {
      let got = 0;
      await ctx.ui.custom(() => ({ render: () => ['trapped, got ' + got], invalidate() {},
        handleInput() { ctx.ui.setStatus('trap', how + ' got ' + ++got); } }), { overlay: how === 'over' });
    } });`,
  );
  const { enter, see, key, read, type } = await start(t, new FakeRoam());
  await delay(300);
  for (const how of ['over', 'panel']) {
    await enter(`/trap ${how}`);
    await delay(50);
    key(press.ctrlC);
    key(press.ctrlC);
    // The first shows as status text, for an overlay is not in what this reads.
    await see(/over got 2|trapped, got 2/);
    key(press.ctrlC);
    await delay(30);
    await type(`out of ${how}`);
    await see(RegExp(`out of ${how}`));
    assert.doesNotMatch(read(), /trapped/);
    key(press.ctrlU);
  }
});
