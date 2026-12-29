import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { ProcessTerminal, TuiMainScreen, stripTerminalSequences } from '@earendil-works/pi-tui';
import { hotkeys, keys, loadKeys } from '../src/tui/keys.ts';
import { keyDisplayText } from '../src/tui/pi.ts';
import { SettingsManager } from '../src/tui/pi.ts';
import { shell } from '../src/tui/shell.ts';
import { press } from './panel.ts';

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

test('without a file the keys are Pi’s, plus Ctrl+R for the session picker', () => {
  assert.equal(loadKeys(), '');
  assert.ok(keys.matches(press.ctrlL, 'app.model.select'));
  assert.ok(keys.matches(press.shiftTab, 'app.thinking.cycle'));
  assert.ok(keys.matches(press.ctrlR, 'app.session.resume'), 'Loom’s one default of its own');
  assert.ok(
    keys.matches(press.ctrlR, 'app.session.rename'),
    'inside the picker the same key renames, as in Pi',
  );
  assert.equal(
    keyDisplayText('app.model.cycleBackward'),
    process.platform === 'win32' ? 'Alt+P' : 'Shift+Ctrl+P',
  );
  assert.equal(keyDisplayText('app.session.new'), '');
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
  assert.ok(keys.matches(press.ctrlK, 'app.model.select'));
  assert.ok(!keys.matches(press.ctrlL, 'app.model.select'));
  assert.ok(keys.matches(press.ctrlN, 'app.session.new') && keys.matches(press.altN, 'app.session.new'));
  assert.ok(!keys.matches(press.ctrlP, 'app.model.cycleForward'));
  assert.ok(!keys.matches(press.ctrlR, 'app.session.resume'), 'the person may take Loom’s default away');
  assert.ok(
    keys.matches(press.ctrlY, 'app.thinking.cycle'),
    'a name from before Pi renamed its actions still works',
  );
  assert.match(hotkeys(), /\| `ctrl\+k` \| Open model selector \| `app\.model\.select` \|/);
  assert.match(hotkeys(), /\| `unbound` \| Cycle to next model \| `app\.model\.cycleForward` \|/);
});

test('a broken file leaves the defaults, as in Pi; one key given to two actions is named', (t) => {
  assert.equal(file(t, '{ "app.model.select": '), '');
  assert.ok(keys.matches(press.ctrlL, 'app.model.select'));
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
    screen ??= this;
  });
  const read = () => screen.render(70).map(stripTerminalSequences).join(press.ctrlJ);
  file(t, {
    'app.model.select': 'ctrl+k',
    'app.interrupt': 'ctrl+k',
    'app.session.tree': 'alt+t',
    'app.thinking.toggle': 'ctrl+y',
    'tui.select.down': 'ctrl+j',
    'tui.input.newLine': 'shift+enter',
  });
  const calls: string[] = [];
  const ui = shell(
    { commands: [], submit: async () => {}, run: (action) => calls.push(action) },
    undefined,
    SettingsManager.inMemory({ tuiMode: 'regular', hideThinkingBlock: true }),
  );
  t.after(() => ui.close());
  ui.render({ busy: false, canSend: true, canStop: true, items: [] });
  for (const data of [press.ctrlL, press.ctrlK, press.altT]) key(data);
  assert.deepEqual(calls, ['model', 'tree']);
  ui.render({ busy: true, canSend: true, canStop: true, items: [{ kind: 'thinking', text: 'hidden' }] });
  assert.match(read(), /Thinking\.\.\. \(Ctrl\+Y to expand\)/, 'a hint names the key that is bound now');
  key(press.ctrlK);
  assert.deepEqual(calls, ['model', 'tree', 'abort'], 'while the agent works the same key stops it first');

  const choice = ui.choose('Pick', ['one', 'two']);
  key(press.ctrlJ);
  key(press.enter);
  assert.equal(await choice, 1, 'the remapped list key moved Pi’s selection');
  const cancelled = ui.choose('Pick', ['one']);
  key(press.ctrlC);
  assert.equal(await cancelled, undefined, 'Ctrl+C still closes a picker');
  assert.deepEqual(calls, ['model', 'tree', 'abort']);
});
