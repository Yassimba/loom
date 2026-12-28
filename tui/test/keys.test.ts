import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { ProcessTerminal, TuiMainScreen, stripTerminalSequences } from '@earendil-works/pi-tui';
import { hotkeys, keyName, loadKeys, pressed } from '../src/tui/keys.ts';
import { shell } from '../src/tui/shell.ts';

// Pi's agent folder for these tests: the person's own keybindings.json is never read.
const folder = mkdtempSync(join(tmpdir(), 'loom-keys-'));
const before = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = folder;
test.after(() => {
  rmSync(folder, { recursive: true, force: true });
  if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = before;
});
const path = join(folder, 'keybindings.json');
function file(t: TestContext, content: unknown) {
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
  t.after(() => {
    rmSync(path, { force: true });
    loadKeys();
  });
  return loadKeys();
}
const CTRL_K = '\x0b';
const CTRL_L = '\x0c';
const CTRL_P = '\x10';
const CTRL_R = '\x12';

test('without a file the keys are Pi’s, plus Ctrl+R for the session picker', () => {
  assert.equal(loadKeys(), '');
  assert.ok(pressed(CTRL_L, 'app.model.select'));
  assert.ok(pressed('\x1b[Z', 'app.thinking.cycle'));
  assert.ok(pressed(CTRL_R, 'app.session.resume'), 'Loom’s one default of its own');
  assert.ok(pressed(CTRL_R, 'app.session.rename'), 'inside the picker the same key renames, as in Pi');
  assert.equal(keyName('app.model.cycleBackward'), 'Shift+Ctrl+P');
  assert.equal(keyName('app.session.new'), '');
});

test('Pi’s file applies: a key replaces the default, a list gives several, an empty list switches it off', (t) => {
  assert.equal(
    file(t, {
      $schema: 'https://pi.dev/schemas/keybindings.schema.json',
      'app.model.select': 'ctrl+k',
      'app.session.new': ['ctrl+n', 'alt+n'],
      'app.model.cycleForward': [],
      'app.session.resume': [],
      cycleThinkingLevel: 'ctrl+y',
    }),
    '',
  );
  assert.ok(pressed(CTRL_K, 'app.model.select'));
  assert.ok(!pressed(CTRL_L, 'app.model.select'));
  assert.ok(pressed('\x0e', 'app.session.new') && pressed('\x1bn', 'app.session.new'));
  assert.ok(!pressed(CTRL_P, 'app.model.cycleForward'));
  assert.ok(!pressed(CTRL_R, 'app.session.resume'), 'the person may take Loom’s default away');
  assert.ok(pressed('\x19', 'app.thinking.cycle'), 'a name from before Pi renamed its actions still works');
  assert.match(hotkeys(), /\| `ctrl\+k` \| Open model selector \| `app\.model\.select` \|/);
  assert.match(hotkeys(), /\| `unbound` \| Cycle to next model \| `app\.model\.cycleForward` \|/);
});

test('a broken file leaves the defaults, as in Pi; one key given to two actions is named', (t) => {
  assert.equal(file(t, '{ "app.model.select": '), '');
  assert.ok(pressed(CTRL_L, 'app.model.select'));
  assert.match(
    file(t, { 'app.tools.expand': 'ctrl+k', 'app.thinking.toggle': 'ctrl+k' }),
    /ctrl\+k is given to app\.tools\.expand and app\.thinking\.toggle/,
  );
});

test('the screen follows the file: Loom’s keys, the hints it prints, and Pi’s own lists', async (t) => {
  let key!: (data: string) => void;
  let screen!: TuiMainScreen;
  const terminal = ProcessTerminal.prototype;
  t.mock.method(terminal, 'start', (input: (data: string) => void) => (key = input));
  for (const name of ['write', 'hideCursor', 'showCursor', 'stop'] as const)
    t.mock.method(terminal, name, () => {});
  t.mock.method(TuiMainScreen.prototype, 'requestRender', function (this: TuiMainScreen) {
    screen = this;
  });
  const read = () => screen.render(70).map(stripTerminalSequences).join('\n');
  file(t, {
    'app.model.select': 'ctrl+k',
    'app.interrupt': 'ctrl+k',
    'app.session.tree': 'alt+t',
    'app.thinking.toggle': 'ctrl+y',
    'tui.select.down': 'ctrl+j',
    'tui.input.newLine': 'shift+enter',
  });
  const calls: string[] = [];
  const ui = shell({ submit: async () => {}, run: (action) => calls.push(action) });
  t.after(() => ui.close());
  ui.render({ busy: false, canSend: true, canStop: true, items: [] });
  for (const data of [CTRL_L, CTRL_K, '\x1bt']) key(data);
  assert.deepEqual(calls, ['model', 'tree']);
  ui.render({ busy: true, canSend: true, canStop: true, items: [{ kind: 'thinking', text: 'hidden' }] });
  assert.match(read(), /Thinking\.\.\. \(Ctrl\+Y to expand\)/, 'a hint names the key that is bound now');
  key(CTRL_K);
  assert.deepEqual(calls, ['model', 'tree', 'abort'], 'while the agent works the same key stops it first');

  const choice = ui.choose('Pick', ['one', 'two']);
  key('\n'); // Ctrl+J
  key('\r');
  assert.equal(await choice, 1, 'the remapped list key moved Pi’s selection');
  const cancelled = ui.choose('Pick', ['one']);
  key('\x03');
  assert.equal(await cancelled, undefined, 'Ctrl+C still closes a picker');
  assert.deepEqual(calls, ['model', 'tree', 'abort']);
});
