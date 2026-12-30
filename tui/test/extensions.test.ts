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
  const { enter, see, type } = await start(t, roam);
  await type('/poll');
  await see(/polls +Open the polls/);
  await enter('/polls today');
  await see(/Lunch\? today draft/);
  await enter('/dark');
  await see(/Unknown command/);
});

test('an extension shows another session', async (t) => {
  put(
    join(own, 'open.ts'),
    `pi.registerCommand('show', { async handler(id, ctx) {
      await ctx.roam.open(id).catch((error) => ctx.ui.notify(error.message));
    } });`,
  );
  const roam = new FakeRoam();
  roam.add('one').said.push('words of one');
  roam.add('two').said.push('words of two');
  const { enter, see } = await start(t, roam, { session: 'one' });
  await see(/words of one/);
  await enter('/show two');
  await see(/words of two/);
  await enter('/show three');
  await see(/Session not found/);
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
  roam.view('one').changed();
  session.busy = false;
  roam.view('one').changed();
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
    pi.registerTool({ name: 'search', parameters: {}, async execute() {} });
    pi.on('before_provider_request', () => {});`,
  );
  put(join(own, 'broken.ts'), `throw Error('no good');`);
  await enter('/reload');
  await see(/greet: the tool search, before_provider_request belong to the agent/);
  assert.match(read(), /broken>\s+no good/);
  assert.match(read(), /'\/new' conflicts with built-in/);
  await enter('/greet');
  await see(/goodbye/);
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
  await see(/not offered anthropic\/none/);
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
  await see(/(Alt|Option)\+K.*Do the thing/i);
});

test('what an extension says at the start of a session stays on screen', async (t) => {
  put(
    join(own, 'says.ts'),
    `pi.on('session_start', (event, ctx) => ctx.ui.notify('hello at ' + event.reason));`,
  );
  const roam = new FakeRoam();
  roam.add('one');
  const { enter, see, key } = await start(t, roam, { session: 'one' });
  await delay(300);
  await enter('/new');
  await see(/hello at new/);
  await enter('/resume');
  await delay(50);
  key(press.enter);
  await see(/hello at resume/);
  await delay(100);
  await see(/hello at resume/);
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
  roam.view('one').changed();
  await delay(50);
  assert.doesNotMatch(read(), /idle now/);
  session.busy = false;
  roam.view('one').changed();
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

test('a session that opens while its agent works tells that it works, and then that it is done', async (t) => {
  put(
    join(own, 'told.ts'),
    `
    const told = (globalThis.told ??= []);
    for (const event of ['session_start', 'session_shutdown', 'agent_start', 'agent_settled']) pi.on(event, () => { told.push(event); });`,
  );
  const roam = new FakeRoam();
  const session = roam.add('one', 'one', true);
  await start(t, roam, { session: 'one' });
  await delay(300);
  const { told } = globalThis as unknown as { told: string[] };
  assert.deepEqual(told.splice(0), ['session_start', 'agent_start']);
  session.busy = false;
  roam.view('one').changed();
  await delay(50);
  assert.deepEqual(told.splice(0), ['agent_settled']);
});

test('each session gets its extensions fresh, and nothing of the last one reaches it', async (t) => {
  put(
    join(own, 'fresh.ts'),
    `
    let seen = 0;
    pi.on('session_start', (event, ctx) => {
      seen++;
      ctx.ui.setWidget('count', ['seen ' + seen + ' ' + event.reason]);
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

test('an extension that does not load is named where the person looks, also after a long chat', async (t) => {
  mkdirSync(own, { recursive: true });
  writeFileSync(join(own, 'broken.ts'), 'export default function (pi) {');
  const roam = new FakeRoam();
  roam.add('one').said.push('the last thing said');
  const { enter, see } = await start(t, roam, { session: 'one' });
  await see(/the last thing said[^]*broken did not load/);
  await enter('/reload');
  await see(/the last thing said[^]*broken did not load/);
});

test('what an extension says to the agent goes to Roam, and what only a local agent has is named', async (t) => {
  put(
    join(own, 'says.ts'),
    `
    pi.registerCommand('nudge', { async handler() {
      pi.sendMessage({ customType: 'x', content: 'look again', display: true }, { triggerTurn: true });
    } });
    pi.registerCommand('tools', { async handler() { pi.setActiveTools([]); } });`,
  );
  const roam = new FakeRoam();
  roam.add('one');
  const { enter, see } = await start(t, roam, { session: 'one' });
  await enter('/nudge');
  for (let i = 0; i < 100 && !roam.submitted.length; i++) await delay(10);
  assert.deepEqual(roam.submitted[0]?.parts, ['look again']);
  await enter('/tools');
  await see(/pi\.setActiveTools belongs to the agent/);
});

test('an extension that never finishes loading is named, and Loom starts without it', async (t) => {
  put(join(own, 'a-stuck.ts'), `return new Promise(() => {});`);
  put(
    join(own, 'fine.ts'),
    `pi.registerCommand('fine', { async handler(_, ctx) { ctx.ui.notify('all fine'); } });`,
  );
  const { enter, see } = await start(t, new FakeRoam());
  await see(/a-stuck did not load: .*not finish/);
  await enter('/fine');
  await see(/all fine/);
});

test('an older line of an extension keeps its words when a newer one is drawn', async (t) => {
  put(
    join(own, 'lines.ts'),
    `
    pi.registerCommand('line', { async handler(words, ctx) { ctx.ui.notify(words); ctx.ui.setTheme(ctx.ui.theme); } });`,
  );
  const { enter, see } = await start(t, new FakeRoam());
  await enter('/line the first');
  await enter('/nonsense');
  await enter('/line the second');
  await see(/the first[^]*Unknown command[^]*the second/);
});
