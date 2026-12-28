import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import {
  ProcessTerminal,
  resetCapabilitiesCache,
  TuiAltScreen,
  TuiMainScreen,
  stripTerminalSequences,
  visibleWidth,
} from '@earendil-works/pi-tui';
import { commands } from '../src/commands.ts';
import { shell } from '../src/tui/shell.ts';
import { SettingsManager, theme } from '../src/tui/pi.ts';

function setup(
  t: TestContext,
  submit = async (_text: string, _mode?: string) => {},
  settings: Parameters<typeof SettingsManager.inMemory>[0] = {},
) {
  let key!: (data: string) => void;
  let screen!: TuiMainScreen;
  const terminal = ProcessTerminal.prototype;
  const start = t.mock.method(terminal, 'start', (input: (data: string) => void) => {
    key = input;
  });
  for (const name of ['write', 'hideCursor', 'showCursor', 'setTitle'] as const)
    t.mock.method(terminal, name, () => {});
  const stop = t.mock.method(terminal, 'stop', () => {});
  t.mock.method(TuiMainScreen.prototype, 'requestRender', function (this: TuiMainScreen) {
    screen ??= this;
  });
  const calls: string[] = [];
  const mac = {
    clipboard: 'from clipboard',
    files: undefined as string[] | undefined,
    ran: [] as [string, string][],
    copied: [] as string[],
    opened: [] as string[],
    resume: undefined as (() => void) | undefined,
  };
  const ui = shell(
    {
      commands,
      submit,
      run: (action) => calls.push(action),
      upload: () => async (name) => `/uploads/${name}`,
    },
    {
      async paste(upload) {
        if (!mac.files) return { text: mac.clipboard };
        return { files: upload ? await Promise.all(mac.files.map((f) => upload(f, new Blob()))) : mac.files };
      },
      async copy(text) {
        mac.copied.push(text);
      },
      external: async (text, command) => `${text} (edited in ${command})`,
      bash: (command, cwd, _settings, { onChunk, signal }) =>
        new Promise((resolve) => {
          mac.ran.push([command, cwd]);
          onChunk(`output of ${command}`);
          const end = (cancelled: boolean) =>
            resolve({
              output: `output of ${command}`,
              exitCode: cancelled ? undefined : 0,
              cancelled,
              truncated: false,
            });
          signal.addEventListener('abort', () => end(true));
          if (command !== 'sleep') end(false);
        }),
      suspend(back) {
        mac.resume = back;
      },
      open: (url) => void mac.opened.push(url),
    },
    SettingsManager.inMemory({ tuiMode: 'regular', hideThinkingBlock: true, ...settings }),
  );
  t.after(() => ui.close());
  ui.render({ busy: false, canStop: false, canSend: true, items: [] });
  function read(width = 60) {
    const rows = screen.render(width);
    for (const row of rows) assert.ok(visibleWidth(row) <= width, row);
    return rows.map((row) => stripTerminalSequences(row).trimEnd()).join('\n');
  }
  const raw = (width = 60) => screen.render(width).join('\n');
  return { key, ui, read, raw, calls, stop, start, mac };
}

test('disclosure keys, safe message and footer text, and shortcuts', (t) => {
  const { ui, key, read, calls } = setup(t);
  ui.render({
    busy: true,
    canStop: true,
    canSend: true,
    items: [
      { kind: 'user', text: 'Question' },
      { kind: 'assistant', text: '**Answer**\x1b[2J' },
      { kind: 'thinking', text: 'Reasoning' },
      {
        kind: 'tool',
        title: 'read',
        text: '',
        tool: {
          id: 'c1',
          args: { path: 'a' },
          result: {
            content: [{ type: 'text', text: Array.from({ length: 30 }, (_, i) => `row ${i}`).join('\n') }],
            isError: false,
          } as never,
        },
      },
    ],
  });
  ui.footer({ folder: '/work', model: 'model\x1b]0;title\x07' });
  assert.match(read(), /Answer \[2J/);
  assert.match(read(), /model \]0;title/);
  assert.doesNotMatch(read(), /Reasoning|row 29/);
  key('\x0f');
  key('\x14');
  assert.match(read(26), /Reasoning[\s\S]*row 29/);
  for (const k of ['\x1b', '\x0c', '\x12', '\x04', 'x', '\x03', '\x03', '\x03']) key(k);
  assert.deepEqual(calls, ['abort', 'model', 'resume', 'quit', 'quit']);
});

test('Pi’s question box takes the editor’s place, answers the option chosen and gives the draft back', async (t) => {
  const { ui, key, read, stop } = setup(t);
  key('draft');
  const choice = ui.choose('Create a project?', ['Yes, create it', 'No\x1b[2J, leave it']);
  assert.match(read(), /Create a project\?[\s\S]*Yes, create it[\s\S]*No \[2J, leave it/);
  assert.doesNotMatch(read(), /draft/);
  key('\x1b[B');
  key('\r');
  assert.equal(await choice, 1);
  assert.match(read(), /draft/);
  const cancel = ui.choose('Again?', ['Yes']);
  key('\x1b');
  assert.equal(await cancel, undefined);
  const pending = ui.choose('Again?', ['Yes']);
  ui.close();
  ui.close();
  assert.equal(await pending, undefined);
  assert.equal(stop.mock.callCount(), 1);
});

test('what Loom has to say sits in the conversation as Markdown until the session changes', (t) => {
  const { ui, read } = setup(t);
  ui.target('a');
  ui.tell('Keyboard Shortcuts', '| Key | Action |\n|---|---|\n| `enter` | Send message |');
  assert.match(read(), /Keyboard Shortcuts[\s\S]*Key\s+│ Action[\s\S]*enter\s+│ Send message/);
  ui.target('a');
  assert.match(read(), /Keyboard Shortcuts/, 'the same session keeps it');
  ui.target('b');
  assert.doesNotMatch(read(), /Keyboard Shortcuts/);
});

test('failed submission restores draft without replacing newer input', async (t) => {
  const { key, read } = setup(t, async () => {
    throw Error('offline');
  });
  key('first');
  key('\r');
  await Promise.resolve();
  assert.match(read(), /offline[\s\S]*first/);
  key('\r');
  key('second');
  await Promise.resolve();
  assert.match(read(), /second/);
  key('\x03');
  key('\x1b[A');
  assert.match(read(), /first/);
});

test('switching sessions isolates editor drafts and history', (t) => {
  const { key, ui, read } = setup(t);
  ui.target('a');
  key('private');
  key('\r');
  key('unfinished');
  ui.target('b');
  key('\x1b[A');
  assert.doesNotMatch(read(), /private|unfinished/);
  ui.target('a');
  assert.match(read(), /unfinished/);
});

test('what is typed before the first message stays when its session is made, and /new starts empty', (t) => {
  const { key, ui, read } = setup(t);
  ui.target(undefined);
  for (const char of 'typed early') key(char);
  ui.target(undefined, { directory: '/work' });
  assert.match(read(), /typed early/);
  ui.target('a');
  assert.match(read(), /typed early/);
  ui.target(undefined);
  assert.doesNotMatch(read(), /typed early/);
  ui.target('a');
  assert.match(read(), /typed early/);
});

test('typing a skill prefix shows a menu and Tab completes in the actual Pi editor', async (t) => {
  const { key, ui, read } = setup(t);
  ui.target('test', { skills: [{ name: 'blueprint', description: 'Design changes' }] });
  for (const prefix of ['/blu', '@blu']) {
    for (const char of prefix) key(char);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.match(read(), /blueprint/);
    key('\t');
    assert.match(read(), prefix.startsWith('/') ? /\/skill:blueprint/ : /@blueprint/);
    key('\x03');
  }
});

test('Tab goes down one folder after another for /add-dir, and Enter keeps the one reached', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'loom-folders-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'team/backend/src'), { recursive: true });
  writeFileSync(join(root, 'team/notes.txt'), '');
  const sent: string[] = [];
  const { key, ui, read } = setup(t, async (text) => void sent.push(text));
  ui.target('one', { directory: root });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  for (const char of '/add-dir te') key(char);
  await settle();
  key('\t');
  await settle();
  assert.match(read(), /\/add-dir team[\\/]\n[^]*→ \.\/\n\s+backend[\\/]/);
  assert.doesNotMatch(read(), /notes\.txt/);
  key('\x1b[B');
  key('\t');
  await settle();
  assert.match(read(), /\/add-dir team[\\/]backend[\\/]\n[^]*→ \.\/\n\s+src[\\/]/);
  key('\r');
  await settle();
  assert.deepEqual(sent, []);
  key('\r');
  await settle();
  assert.deepEqual(sent, ['/add-dir ' + join('team', 'backend', sep)]);
});

test('Loom Mermaid draws streamed and saved diagrams, preserving prose and ordinary code', (t) => {
  const { ui, read } = setup(t);
  const source = 'Before\n\n```mermaid\nflowchart LR\nA[Old]:::red --> B[New]:::green';
  const show = (text: string, streaming: boolean) =>
    ui.render({
      busy: streaming,
      canSend: true,
      canStop: true,
      items: [{ kind: 'assistant', text, streaming }],
    });
  show(source, true);
  assert.match(read(), /Drawing Mermaid/);
  show(source + '\n', true);
  assert.match(read(), /Old .*▶.*New/);
  show(source + '\n```\n\nAfter\n\n```ts\nconst x = 1;\n```', false);
  for (const width of [80, 26, 80]) {
    const frame = read(width);
    assert.match(frame, /Before[\s\S]*Old .*▶.*New[\s\S]*After[\s\S]*const x = 1/);
    assert.doesNotMatch(frame, /flowchart LR|:::green/);
  }
  show(source, false);
  assert.match(read(), /Old .*▶.*New/);
  show('```mermaid\nunsupported diagram\n```', false);
  assert.match(read(), /unsupported diagram/);
});

test('a tool call is one Pi box that follows its output, collapses, expands and stays safe', (t) => {
  const { ui, key, read } = setup(t);
  const args = { command: 'git log\x1b[2J', timeout: 10 };
  const show = (title: string, tool: object) =>
    ui.render({
      busy: false,
      canSend: true,
      canStop: true,
      items: [{ kind: 'tool', title, text: '', tool: { id: 'c1', args, ...tool } }],
    });
  const lines = (text: string) => ({ content: [{ type: 'text', text }] });
  show('bash', {});
  assert.match(read(), /\$ git log \(timeout 10s\)/);
  show('bash', { live: { callId: 'c1', name: 'bash', status: 'running', output: 'first' } });
  assert.match(read(), /first/);
  assert.doesNotMatch(read(), /Took/);
  const output = Array.from({ length: 19 }, (_, i) => `\x1b[31mrow ${i}\x1b[0m\x1b]0;title\x07`).join('\n');
  show('bash', { result: { ...lines(output), isError: false, durationMs: 200 } });
  assert.match(read(), /14 earlier lines, ctrl\+o to expand[\s\S]*row 14\n[\s\S]*row 18\n[\s\S]*Took 0\.2s/);
  assert.doesNotMatch(read(), /first|row 13|title/);
  key('\x0f');
  assert.match(read(), /row 0\n/);
  key('\x0f');

  show('some_plugin_tool', { result: { ...lines(output), isError: false } });
  assert.match(read(), /some_plugin_tool/);
  show('edit', {
    args: { path: 'a.ts', edits: [{ oldText: 'x', newText: 'y' }] },
    result: { ...lines('ok'), details: { diff: '-1 \told\n+1 \tnew' }, isError: false },
  });
  assert.match(read(), /edit a\.ts[\s\S]*-1 +old[\s\S]*\+1 +new/);
});

test('a running call counts up, keeps its time when expanded, and stops counting once gone', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'] });
  const cleared = t.mock.method(globalThis, 'clearInterval');
  const { ui, key, read } = setup(t);
  const live = { callId: 'c1', name: 'bash', status: 'running', output: 'working' };
  const show = (tool?: object) =>
    ui.render({
      busy: true,
      canSend: true,
      canStop: true,
      items: tool
        ? [{ kind: 'tool', title: 'bash', text: '', tool: { id: 'c1', args: { command: 'x' }, ...tool } }]
        : [],
    });
  show({ live });
  t.mock.timers.tick(3000);
  assert.match(read(), /Elapsed 3\.0s/);
  key('\x0f');
  assert.match(read(), /Elapsed 3\.0s/);
  const notice = '<harness>\n[error] Command exited with code 3\n[warn] Cut short\n</harness>';
  show({
    result: {
      content: [
        { type: 'text', text: 'said <harness>' },
        { type: 'text', text: notice },
      ],
      isError: true,
      durationMs: 3100,
    },
  });
  assert.match(read(), /said <harness>\n Command exited with code 3\n \[warn\] Cut short\n[\s\S]*Took 3\.1s/);
  assert.equal(cleared.mock.callCount(), 1);

  show();
  show({ live });
  show();
  assert.equal(cleared.mock.callCount(), 2);
  show({ live });
  show({});
  assert.equal(cleared.mock.callCount(), 3);
  assert.doesNotMatch(read(), /Elapsed|Took/);
  show({ live });
  ui.close();
  assert.equal(cleared.mock.callCount(), 5);
});

const settle = () => new Promise((resolve) => setImmediate(resolve));

const windows = process.platform === 'win32';
/** The keys that Pi binds differently on Windows. */
const stock = windows
  ? { previousModel: '\x1bp', followUp: '\x11', dequeue: '\x1bq' }
  : { previousModel: '\x1b[112;6u', followUp: '\x1b\r', dequeue: '\x1b[1;3A' };

test('stock shortcuts for models, thinking and the queue reach the session, but not through a picker', async (t) => {
  const { key, ui, calls } = setup(t);
  for (const k of ['\x1b[Z', '\x10', stock.previousModel, stock.dequeue]) key(k);
  assert.deepEqual(calls, ['cycle-thinking', 'next-model', 'previous-model', 'dequeue']);
  const open = ui.choose('Models', ['a', 'b']);
  key('\x10');
  key('\x1b[Z');
  assert.equal(calls.length, 4);
  key('\x1b');
  assert.equal(await open, undefined);
});

test('the follow-up key queues the draft as a follow-up and gives it back when Roam refuses it', async (t) => {
  const sent: unknown[] = [];
  let refuse = false;
  const { key, read } = setup(t, async (text, mode) => {
    sent.push([text, mode]);
    if (refuse) throw Error('offline');
  });
  key(stock.followUp);
  assert.deepEqual(sent, [], 'an empty editor queues nothing');
  key('after this');
  key(stock.followUp);
  key('now');
  key('\r');
  await settle();
  assert.deepEqual(sent, [
    ['after this', 'followUp'],
    ['now', undefined],
  ]);
  assert.doesNotMatch(read(), /after this|now/);
  refuse = true;
  key('keep me');
  key(stock.followUp);
  await settle();
  assert.match(read(), /offline[\s\S]*keep me/);
});

test('clipboard, copy, external editor and suspend go through the computer and hand the terminal back', async (t) => {
  const { key, ui, read, mac, start, stop } = setup(t, undefined, { externalEditor: 'my-editor --wait' });
  mac.files = ['my notes.md', 'a.png'];
  ui.target('remote', {});
  key('look');
  key('\x16');
  await settle();
  assert.match(read(), /look @"\/uploads\/my notes\.md" @\/uploads\/a\.png/, 'copied to the other machine');
  key('\x03');
  ui.target('local', { directory: '/work' });
  key('\x16');
  await settle();
  assert.match(read(), /@"my notes\.md" @a\.png/);
  key('\x03');
  mac.files = undefined;
  key('see ');
  key('\x16');
  await settle();
  assert.match(read(), /see from clipboard/);

  key('\x18');
  await settle();
  assert.match(read(), /No reply to copy yet/);
  ui.render({
    busy: true,
    canSend: true,
    canStop: true,
    items: [
      { kind: 'assistant', text: 'finished' },
      { kind: 'assistant', text: 'still typing', streaming: true },
    ],
  });
  key('\x18');
  await settle();
  assert.deepEqual(mac.copied, ['finished']);

  const before = [start.mock.callCount(), stop.mock.callCount()];
  key('\x07');
  await settle();
  assert.match(read(), /see from clipboard \(edited in my-editor --wait\)/);
  assert.deepEqual([start.mock.callCount(), stop.mock.callCount()], [before[0] + 1, before[1] + 1]);

  if (windows) return;
  key('\x1a');
  assert.equal(stop.mock.callCount(), before[1] + 2);
  assert.equal(start.mock.callCount(), before[0] + 1, 'the terminal stays released while suspended');
  mac.resume!();
  mac.resume!();
  assert.equal(start.mock.callCount(), before[0] + 2);
});

test('Pi’s settings shape the screen: padding, suggestions, progress and the double Escape', async (t) => {
  const progress = t.mock.method(ProcessTerminal.prototype, 'setProgress', () => {});
  const skills = Array.from({ length: 12 }, (_, i) => ({ name: `skill${i}`, description: '' }));
  const { key, ui, read, calls } = setup(t, undefined, {
    editorPaddingX: 2,
    outputPad: 0,
    autocompleteMaxVisible: 3,
    markdown: { codeBlockIndent: '>>>>' },
    terminal: { showTerminalProgress: true },
  });
  const idle = { busy: false, canSend: true, canStop: true };
  ui.footer({ folder: '/work' });
  ui.render({ ...idle, items: [{ kind: 'assistant', text: 'flush\n\n```\ncode\n```' }] });
  assert.match(read(), /^flush$/m);
  assert.match(read(), /^>>>>code$/m);
  assert.match(read(), /^  \/work$/m, 'the footer lines up with the text being typed');

  ui.render({ ...idle, busy: true, items: [] });
  ui.render({ ...idle, items: [] });
  assert.deepEqual(
    progress.mock.calls.map((call) => call.arguments[0]),
    [true, false],
  );

  key('\x1b');
  assert.deepEqual(calls, []);
  key('\x1b');
  assert.deepEqual(calls, ['tree']);
  const { ui: other, key: press, read: see, calls: run } = setup(t);
  run.push = () => {
    void other.choose('Tree', ['entry']);
    return 0;
  };
  press('\x1b');
  press('\x1b');
  assert.match(see(), /Tree[^]*entry/, 'the second Escape opens the tree and does not close it again');
  key('\x1b');
  key('x');
  key('\x1b');
  assert.deepEqual(calls, ['tree'], 'a draft is no empty editor');

  key('\x03');
  ui.target('a', { skills });
  for (const char of '/skill:') key(char);
  await settle();
  assert.equal(read().match(/skill:skill\d/g)?.length, 3);
});

test('the footer follows the branch of a folder on this computer, and shows none for a remote one', async (t) => {
  const repo = mkdtempSync(join(tmpdir(), 'loom-branch-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  mkdirSync(join(repo, '.git'));
  const head = join(repo, '.git/HEAD');
  writeFileSync(head, 'ref: refs/heads/first\n');
  const { ui, read } = setup(t);
  ui.footer({ folder: '/r' });
  ui.target('a', { directory: repo });
  assert.match(read(), /\/r \(first\)/);
  for (let i = 0; i < 100 && !read().includes('(second)'); i++) {
    if (i % 20 === 0) writeFileSync(head, 'ref: refs/heads/second\n');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.match(read(), /\/r \(second\)/);
  ui.target('b', {});
  assert.doesNotMatch(read(), /second/);
});

test('Up recalls what was said before the session was opened, once, and an auto-compaction says so', (t) => {
  const { key, ui, read } = setup(t);
  ui.target('a');
  ui.recall(['first question', 'second question']);
  ui.recall(['first question', 'second question']);
  key('\x1b[A');
  assert.match(read(), /second question/);
  key('\x1b[A');
  assert.match(read(), /first question/);
  key('\x1b[A');
  assert.match(read(), /first question/);

  const view = { busy: true, canSend: true, canStop: true, items: [] };
  ui.render({ ...view, compacting: 'manual' });
  assert.match(read(), /Compacting context/);
  ui.render({ ...view, compacting: 'threshold' });
  assert.match(read(), /Auto-compacting/);
});

test('Pi’s settings screen changes the running screen, and auto-compact goes to the session', async (t) => {
  const { ui, key, read } = setup(t, undefined, { editorPaddingX: 0 });
  ui.footer({ folder: '/work' });
  const asked: boolean[] = [];
  const closed = ui.settings({ on: true, change: (on) => asked.push(on) });
  assert.match(read(100), /Auto-compact/);
  assert.doesNotMatch(read(100), /Transport|Changelog/, 'what only changes Pi is left out');
  key('\r');
  assert.deepEqual(asked, [false]);
  for (const char of 'editor padding') key(char);
  key('\r');
  key('\x1b');
  await closed;
  assert.match(read(), /^ \/work$/m, 'the new padding shows at once');
});

test('the terminal’s title names the session, and /copy says what it did', async (t) => {
  const { ui, mac } = setup(t);
  const title = t.mock.method(ProcessTerminal.prototype, 'setTitle', () => {});
  ui.footer({ folder: '/work/app' });
  ui.footer({ folder: '/work/app', name: 'Fix it\x07' });
  ui.footer({ folder: '/work/app', name: 'Fix it\x07', model: 'm' });
  const titles = title.mock.calls.map((call) => String(call.arguments[0]));
  assert.equal(titles[0], 'loom - app');
  assert.match(titles[1], /^loom - Fix it.* - app$/);
  assert.doesNotMatch(titles[1], /\x07/);
  assert.equal(titles.length, 2, 'it is set only when it changes');
  assert.equal(await ui.copyReply(), 'No reply to copy yet');
  ui.render({
    busy: false,
    canSend: true,
    canStop: true,
    items: [{ kind: 'assistant', text: 'the answer' }],
  });
  assert.equal(await ui.copyReply(), 'Copied the last reply');
  assert.deepEqual(mac.copied, ['the answer']);
});

test('a tool’s picture is drawn where the terminal can, unless Pi’s settings say no', (t) => {
  t.after(resetCapabilitiesCache);
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const items = [
    {
      kind: 'tool' as const,
      title: 'read',
      text: '',
      tool: {
        id: 'c1',
        args: { path: 'a.png' },
        result: { content: [{ type: 'image', mimeType: 'image/png', data: png }], isError: false } as never,
      },
    },
  ];
  const draw = (showImages: boolean) => {
    const { ui, raw } = setup(t, undefined, { terminal: { images: 'kitty', showImages } });
    ui.render({ busy: false, canSend: true, canStop: true, items });
    return raw();
  };
  assert.ok(draw(true).includes(png), 'its data reaches the terminal whole');
  assert.ok(!draw(false).includes(png));
});

test('! runs a command here and keeps its output for the next message; !! keeps it from the agent', async (t) => {
  const sent: string[] = [];
  const { key, ui, read, mac } = setup(t, async (text) => void sent.push(text));
  const type = async (text: string) => {
    for (const char of text) key(char);
    key('\r');
    await settle();
  };
  await type('!ls');
  assert.match(read(), /still opening/, 'where it would run is not known yet');
  key('\x03');
  ui.target('remote', {});
  await type('!ls');
  assert.match(read(), /runs on this computer[^]*!ls/, 'not for a session on another machine');
  key('\x03');

  ui.target('a', { directory: '/work' });
  await type('!ls -la');
  await type('!! env');
  assert.deepEqual(mac.ran, [
    ['ls -la', '/work'],
    ['env', '/work'],
  ]);
  assert.match(read(), /\$ ls -la[^]*output of ls -la[^]*\$ env[^]*output of env/);
  assert.deepEqual(sent, [], 'neither starts the agent');

  ui.target('b', { directory: '/work' });
  assert.doesNotMatch(read(), /output of/, 'they belong to their session');
  assert.equal(ui.commandOutput().text, '');
  ui.target('a', { directory: '/work' });
  await type('!sleep');
  await type('!ls');
  assert.match(read(), /already running/);
  key('\x03');
  assert.doesNotMatch(ui.commandOutput().text, /sleep/, 'one that runs is not sent yet');
  key('\x1b');
  await settle();
  const output = ui.commandOutput();
  assert.match(output.text, /^Ran `ls -la`\n```\noutput of ls -la\n```\n\nRan `sleep`[^]*cancelled/);
  assert.doesNotMatch(output.text, /env/);
  output.clear();
  assert.doesNotMatch(read(), /output of/, 'all of them leave the screen with the message');
  assert.equal(ui.commandOutput().text, '');
});

test('messages taken back from the queue join the draft without replacing it', (t) => {
  const { key, ui, read } = setup(t);
  key('typing');
  ui.restore('queued one\n\nqueued two');
  assert.match(read(), /queued one[\s\S]*queued two[\s\S]*typing/);
});

const opens = (styled: (text: string) => string) => styled('\0').split('\0')[0];

test('messages are Pi’s own blocks in the Pi theme: yours on its background, thinking folded, errors in red', (t) => {
  const { key, ui, read, raw } = setup(t);
  ui.render({
    busy: true,
    canSend: true,
    canStop: true,
    items: [
      { kind: 'user', text: 'my question' },
      { kind: 'user', title: 'Sam', text: 'from a colleague' },
      { kind: 'thinking', text: 'weighing it' },
      { kind: 'assistant', text: 'a **bold** answer' },
      { kind: 'error', text: 'model fell over' },
      { kind: 'compaction', text: 'The summary Roam kept.', tokens: 41_500 },
      { kind: 'compaction', text: 'An older one.' },
      { kind: 'note', title: 'Context', text: 'Reset' },
    ],
    queued: [
      { mode: 'steer', text: 'do this first' },
      { mode: 'followUp', text: 'then\x1b[2J this' },
    ],
  });
  const screen = read();
  assert.match(
    screen,
    /my question[\s\S]*Sam: from a colleague[\s\S]*Thinking\.\.\. \(Ctrl\+T to expand\)[\s\S]*a bold answer[\s\S]*Error: model fell over[\s\S]*\[compaction\][\s\S]*Compacted from 41,500 tokens \(.* to expand\)[\s\S]*Context compacted[\s\S]*Context · Reset[\s\S]*Steering: do this first\n Follow-up: then \[2J this\n ↳ (?:(?:Option|Alt)\+Up|Alt\+Q) to edit all queued messages/,
  );
  assert.doesNotMatch(screen, /weighing it/);
  const frame = raw();
  const background = opens((text) => theme.bg('userMessageBg', text));
  assert.ok(
    frame
      .split('\n')
      .find((row) => row.includes('my question'))
      ?.includes(background),
  );
  assert.ok(
    !frame
      .split('\n')
      .find((row) => row.includes('bold'))
      ?.includes(background),
    'replies have none',
  );
  assert.ok(frame.includes(opens((text) => theme.fg('error', text)) + 'Error: model fell over'));
  key('\x14');
  assert.ok(raw().includes(opens((text) => theme.fg('thinkingText', text))), 'thinking in its own colour');
  assert.match(read(), /weighing it/);
});

test('the editor’s border follows the thinking level, and the pickers use the theme’s list colours', async (t) => {
  const { key, ui, raw } = setup(t);
  const border = (level: string) => opens(theme.getThinkingBorderColor(level as never)) + '─';
  ui.footer({ folder: '/w', model: 'm', reasoning: true, thinking: 'high' });
  assert.ok(raw().includes(border('high')));
  ui.footer({ folder: '/w', model: 'm', reasoning: false, thinking: 'high' });
  assert.ok(raw().includes(border('off')), 'a model that cannot think has the plain border');
  ui.target('another session');
  ui.footer({ folder: '/w', model: 'm', reasoning: true, thinking: 'low' });
  assert.ok(raw().includes(border('low')), 'a session opened later gets it too');

  const choice = ui.choose('Pick', ['one', 'two']);
  assert.ok(
    raw().includes(opens((text) => theme.fg('accent', text))),
    'the selected row is in the accent colour',
  );
  key('\x1b');
  await choice;
});

test('the Loom banner opens the screen, and shrinks to its name where the logo would not fit', (t) => {
  const { read } = setup(t);
  const wide = read(80);
  assert.match(wide, /⣦.*Loom\n.*⣿.*Pi Roam in your terminal\.[\s\S]*\/hotkeys List the shortcuts\./);
  const narrow = read(40).split('\n');
  assert.equal(narrow.filter((row) => row.includes('⣿')).length, 0);
  assert.equal(narrow[1], 'Loom');
});

test('while the agent works Pi’s spinner rides the editor’s border, and the screen says so no other way', (t) => {
  const { ui, read, raw } = setup(t);
  const view = { canSend: true, canStop: true, items: [] };
  ui.footer({ folder: '/w', model: 'm', reasoning: true, thinking: 'high' });
  ui.render({ ...view, busy: true });
  assert.match(read(), /^── \S Working ─+$/m);
  assert.doesNotMatch(read(), /to stop/);
  const colour = opens(theme.getThinkingBorderColor('high' as never));
  assert.ok(raw().includes(colour + 'Working'), 'in the border’s colour, as in Pi');
  ui.target('another session');
  assert.match(read(), /^── \S Working ─+$/m, 'it moves to the editor on screen');
  ui.render({ ...view, busy: false });
  assert.doesNotMatch(read(), /Working/);
});

test('thinking starts unfolded when Pi’s settings say so', (t) => {
  let screen!: TuiMainScreen;
  for (const name of ['start', 'stop', 'write', 'hideCursor', 'showCursor'] as const)
    t.mock.method(ProcessTerminal.prototype, name, () => {});
  t.mock.method(TuiMainScreen.prototype, 'requestRender', function (this: TuiMainScreen) {
    screen ??= this;
  });
  const ui = shell(
    { commands: [], submit: async () => {}, run: () => {} },
    undefined,
    SettingsManager.inMemory({ tuiMode: 'regular' }),
  );
  t.after(() => ui.close());
  ui.render({
    busy: false,
    canSend: true,
    canStop: true,
    items: [{ kind: 'thinking', text: 'out in the open' }],
  });
  assert.match(screen.render(60).map(stripTerminalSequences).join('\n'), /out in the open/);
});

test('fullscreen keeps the editor and footer in place while the conversation scrolls above them', (t) => {
  let screen!: TuiAltScreen;
  for (const name of ['start', 'stop', 'write', 'hideCursor', 'showCursor'] as const)
    t.mock.method(ProcessTerminal.prototype, name, () => {});
  t.mock.getter(ProcessTerminal.prototype, 'rows', () => 20);
  t.mock.getter(ProcessTerminal.prototype, 'columns', () => 60);
  t.mock.method(TuiAltScreen.prototype, 'requestRender', function (this: TuiAltScreen) {
    screen ??= this;
  });
  const copied: string[] = [];
  const ui = shell(
    { commands: [], submit: async () => {}, run: () => {} },
    {
      paste: async () => ({ text: '' }),
      copy: async (text) => void copied.push(text),
      external: async (text) => text,
      bash: async () => ({ output: '', exitCode: 0, cancelled: false, truncated: false }),
      suspend() {},
      open() {},
    },
    SettingsManager.inMemory({ tuiMode: 'fullscreen', fullscreenScrollbar: 'always', editorPaddingX: 1 }),
  );
  t.after(() => ui.close());
  const frame = () => {
    screen.renderNow(true);
    return screen.getScreenLines().map((row) => stripTerminalSequences(row).trimEnd());
  };
  ui.footer({ folder: '/work', model: 'm' });
  ui.render({
    busy: false,
    canSend: true,
    canStop: true,
    items: Array.from({ length: 40 }, (_, i) => ({ kind: 'assistant' as const, text: `reply number ${i}` })),
  });
  const rows = frame();
  assert.equal(rows.length, 20, 'one screen, however long the conversation');
  assert.match(rows.at(-1)!, /no-model|m$/);
  assert.match(rows.at(-2)!, /^ \/work/);
  assert.match(rows.join('\n'), /reply number 39/, 'it follows the newest reply');
  assert.doesNotMatch(
    rows.join('\n'),
    /reply number 0\b|⣿/,
    'older replies and the banner have scrolled off',
  );

  screen.scrollToTop();
  const top = frame();
  assert.match(top.join('\n'), /Loom[\s\S]*⣿/);
  assert.match(top[1], /┃$/, 'with Pi’s scrollbar at the edge');
  assert.match(top.at(-2)!, /^ \/work/, 'the footer has not moved');
  assert.doesNotMatch(top.join('\n'), /reply number 39/);

  let left = '';
  t.mock.method(ProcessTerminal.prototype, 'write', (text: string) => (left += text));
  ui.close();
  assert.match(left, /reply number 0\b[\s\S]*reply number 39/, 'the whole conversation stays in the shell');
});

test('a panel that cannot be drawn says why and gives the editor back', async (t) => {
  const { ui, key, read } = setup(t);
  const broken = ui.show(() => {
    throw Error('no such panel');
  });
  await assert.rejects(broken, /no such panel/);
  key('x');
  assert.match(read(), /^x$/m);
});

test('an answer to a command leaves when something else is sent', async (t) => {
  const { ui, read } = setup(t);
  ui.tell('Commands', 'a long table');
  assert.match(read(), /a long table/);
  await ui.submit('hello');
  assert.doesNotMatch(read(), /a long table/);
});
