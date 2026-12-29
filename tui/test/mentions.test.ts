import assert from 'node:assert/strict';
import test from 'node:test';
import type { AutocompleteProvider } from '@earendil-works/pi-tui';
import { mentions } from '../src/mentions.ts';
import { parts } from '../src/roam/skills.ts';

const skills = [{ name: 'blueprint', description: 'Draw' }];
const mention = {
  kind: 'mention',
  type: 'pi.prompt.skill',
  subject: { name: 'blueprint' },
  label: 'blueprint',
};
test('only known skills become Roam mentions, ordinary text stays intact', async () => {
  const known = { skills };
  assert.deepEqual(await parts('/skill:blueprint this', known), [mention, ' this']);
  assert.deepEqual(await parts('please @blueprint, and @someone', known), [
    'please ',
    mention,
    ', and @someone',
  ]);
  assert.deepEqual(await parts('a@blueprint @blueprint/file', known), ['a@blueprint @blueprint/file']);
  await assert.rejects(parts('/skill:missing', known), /Unknown skill/);
});
test('@ and a path that exists becomes a file mention, keeping the words as typed', async () => {
  const asked: string[] = [];
  const machine = 'mac' as never;
  const file = async (path: string) => {
    asked.push(path);
    return ['src/a.ts', 'my notes.md'].includes(path) ? { machine, path: '/w/' + path } : undefined;
  };
  const named = (path: string, label: string) => ({
    kind: 'mention',
    type: 'pi.files.file',
    subject: { machine, path: '/w/' + path },
    label,
  });
  assert.deepEqual(
    await parts('Compare @src/a.ts, @"my notes.md" and @gone @... me@home.nl', { skills, file }),
    [
      'Compare ',
      named('src/a.ts', 'src/a.ts'),
      ', ',
      named('my notes.md', '"my notes.md"'),
      ' and @gone @... me@home.nl',
    ],
  );
  assert.deepEqual(asked, ['src/a.ts,', 'src/a.ts', 'my notes.md', 'gone']);
  asked.length = 0;
  await parts('@Override '.repeat(500), { skills, file });
  assert.ok(asked.length <= 100, 'pasted code does not ask for every @');
});

/** Pi's own completion, which knows the files of this computer and the commands. */
const pi: AutocompleteProvider = {
  applyCompletion: () => ({ lines: [], cursorLine: 0, cursorCol: 0 }),
  getSuggestions: async ([line]) =>
    line.startsWith('/')
      ? { prefix: line, items: [{ value: 'model', label: 'model' }] }
      : { prefix: line, items: [{ value: '@blue.ts', label: 'blue.ts', trigger: '@' }] },
};
const values = async (provider: AutocompleteProvider, text: string) =>
  (
    await provider.getSuggestions([text], 0, text.length, { signal: new AbortController().signal })
  )?.items.map(({ value }) => value);

test('@ completes the skills that match, then the files Pi finds', async () => {
  const here = mentions(pi, () => skills);
  assert.deepEqual(await values(here, 'see @blu'), ['@blueprint', '@blue.ts']);
  assert.deepEqual(await values(here, '/mo'), ['model']);
});

test('in a session on another machine @ completes the files there, and a path completes to nothing', async () => {
  const there = mentions(
    pi,
    () => skills,
    async (query) => {
      assert.equal(query, 'blu');
      return [
        { path: 'docs/blue print.md', kind: 'file' },
        { path: 'blue', kind: 'directory' },
      ];
    },
  );
  assert.deepEqual(await values(there, 'see @blu'), ['@blueprint', '@"docs/blue print.md"', '@blue/']);
  assert.equal(await values(there, 'see src/'), undefined);
  assert.deepEqual(await values(there, '/mo'), ['model'], 'commands complete all the same');
  const gone = mentions(
    pi,
    () => [],
    async () => Promise.reject(Error('offline')),
  );
  assert.equal(await values(gone, '@x'), undefined);
});

test('a file that is picked keeps its @, which makes it a mention in Roam', async () => {
  const found = await mentions(pi, () => []).getSuggestions(['@blu'], 0, 4, {
    signal: new AbortController().signal,
  });
  assert.deepEqual(found?.items, [{ value: '@blue.ts', label: 'blue.ts' }]);
});
