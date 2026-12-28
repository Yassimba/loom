import assert from 'node:assert/strict';
import test from 'node:test';
import { type Component, stripTerminalSequences, type TUI } from '@earendil-works/pi-tui';
import type { Panel } from '../src/tui/dialog.ts';
import type { ModelEntry } from '../src/types.ts';
import { chooseModel, piScope, scopeModels } from '../src/tui/models.ts';

const entry = (provider: string, providerName: string, model: string) =>
  ({
    key: `${provider}/${model}`,
    provider,
    providerName,
    model,
    name: `Name of ${model}`,
    reasoning: true,
    contextWindow: 1000,
  }) as ModelEntry;
const all = [
  entry('id-1', 'OpenAI', 'gpt-6'),
  entry('id-1', 'OpenAI', 'gpt-5'),
  entry('id-2', 'Anthropic', 'claude-opus'),
  entry('id-3', 'Anthropic', 'claude-opus'),
];

/** Presses `keys` in turn, keeping the screen before each and after the last. */
function script(...keys: string[]) {
  const screens: string[] = [];
  const show: Panel = (make) =>
    new Promise((resolve) => {
      const panel: Component = make({ requestRender() {} } as TUI, resolve);
      const read = () => screens.push(panel.render(120).map(stripTerminalSequences).join('\n'));
      read();
      for (const key of keys) {
        panel.handleInput!(key);
        read();
      }
    });
  return { show, screens };
}
const [enter, escape, tab, clear, save] = ['\r', '\x1b', '\t', '\x18', '\x13'];
const never: Panel = () => assert.fail('no picker expected');

test('Pi’s model picker names providers as Pi does and answers Roam’s key', async () => {
  const { show, screens } = script('opus', '\x1b[B', enter);
  assert.equal(await chooseModel(all, 'id-1/gpt-6', [], '', show), 'id-3/claude-opus');
  assert.match(screens[0], /→ ✓ gpt-6 .*\[openai\]/);
  assert.match(screens[0], /claude-opus .*\[anthropic\]\s*\n.*claude-opus .*\[anthropic-2\]/);
  assert.doesNotMatch(screens[0], /id-1|\/login/);
  assert.equal(await chooseModel(all, '', [], '', script(escape).show), undefined);
});

test('the model picker opens on the scope, and Tab shows every model', async () => {
  const { show, screens } = script(tab, escape);
  await chooseModel(all, 'id-1/gpt-6', ['id-1/gpt-5', 'gone/model'], '', show);
  assert.match(screens[0], /Scope: all \| scoped/);
  assert.doesNotMatch(screens[0], /gpt-6/);
  assert.match(screens[1], /gpt-6/);
});

test('an exact name needs no picker; part of one opens it filtered', async () => {
  assert.equal(await chooseModel(all, '', [], 'gpt-5', never), 'id-1/gpt-5');
  assert.equal(await chooseModel(all, '', [], 'anthropic-2/claude-opus', never), 'id-3/claude-opus');
  const { show, screens } = script(enter);
  assert.equal(await chooseModel(all, '', [], 'gpt-', show), 'id-1/gpt-6');
  assert.doesNotMatch(screens[0], /claude/);
});

test('Pi’s scope picker reports edits, clears only what the search shows, and saves on request', async () => {
  const changes: string[][] = [];
  const saved: string[][] = [];
  const { show, screens } = script('claude', clear, save, escape);
  await scopeModels(
    all,
    [],
    show,
    (scope) => changes.push(scope),
    (scope) => saved.push(scope),
  );
  assert.match(screens[0], /Model Configuration[\s\S]*all enabled/);
  assert.match(screens[2], /2\/4 enabled\s+\(unsaved\)/);
  assert.deepEqual(changes, [['id-1/gpt-6', 'id-1/gpt-5']]);
  assert.deepEqual(saved, changes);
});

test('a scoped model no longer offered shows as unavailable and is kept', async () => {
  const saved: string[][] = [];
  const { show, screens } = script(save, escape);
  await scopeModels(
    all,
    ['gone/model', 'id-1/gpt-5'],
    show,
    () => {},
    (scope) => saved.push(scope),
  );
  assert.match(screens[0], /gone\/model \[unavailable\]/);
  assert.deepEqual(saved, [['gone/model', 'id-1/gpt-5']]);
});

test('Pi’s own scope applies to Roam’s providers, in order', () => {
  assert.deepEqual(piScope(all, ['anthropic/claude-opus', 'openai-codex/gpt-6', 'groq/none']), [
    'id-2/claude-opus',
    'id-1/gpt-6',
  ]);
  const codex = [...all, entry('id-4', 'OpenAI Codex', 'gpt-6')];
  assert.deepEqual(piScope(codex, ['openai-codex/*']), ['id-4/gpt-6']);
  assert.deepEqual(piScope(all, []), []);
});
