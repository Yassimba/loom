import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completion } from '../src/tui/completion.ts';
import { parts } from '../src/roam/skills.ts';
const skills = [{ name: 'blueprint', description: 'Draw a diagram' }];
const mention = {
  kind: 'mention',
  type: 'pi.prompt.skill',
  subject: { name: 'blueprint' },
  label: 'blueprint',
};
test('Pi command and skill completion, including inline Roam mentions', async () => {
  const provider = completion(skills);
  for (const [text, value] of [
    ['/ne', 'new'],
    ['/blue', 'skill:blueprint'],
    ['/skill:blu', 'skill:blueprint'],
    ['please @blu', '@blueprint'],
  ]) {
    const result = await provider.getSuggestions([text], 0, text.length, {
      signal: new AbortController().signal,
    });
    assert.equal(result?.items[0].value, value);
  }
});
test('/add-dir completes folders, not files', async () => {
  const text = '/add-dir s';
  const result = await completion([], process.cwd()).getSuggestions([text], 0, text.length, {
    signal: new AbortController().signal,
  });
  assert.deepEqual(
    result?.items.map((item) => item.value),
    ['src/'],
  );
});
test('only known skills become Roam mentions, ordinary text stays intact', () => {
  assert.deepEqual(parts('/skill:blueprint this', skills), [mention, ' this']);
  assert.deepEqual(parts('please @blueprint and @someone', skills), ['please ', mention, ' and @someone']);
  assert.deepEqual(parts('a@blueprint @blueprint/file', skills), ['a@blueprint @blueprint/file']);
  assert.throws(() => parts('/skill:missing', skills), /Unknown skill/);
});
