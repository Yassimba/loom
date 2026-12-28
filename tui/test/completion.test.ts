import { sep } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commands } from '../src/commands.ts';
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
  const provider = completion(commands, { skills });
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
test('prompt templates complete by name with their argument hint, unless a command has it', async () => {
  const templates = [
    { name: 'review-pr', description: 'Review a pull request', argumentHint: '<number>' },
    { name: 'model', description: 'A template no one can reach' },
  ];
  const suggest = async (text: string) =>
    (
      await completion(commands, { templates }).getSuggestions([text], 0, text.length, {
        signal: new AbortController().signal,
      })
    )?.items ?? [];
  const [review] = await suggest('/review');
  assert.equal(review.value, 'review-pr');
  assert.match(review.description!, /<number>.*Review a pull request/);
  assert.equal((await suggest('/model')).filter(({ value }) => value === 'model').length, 1);
});
test('/model and /thinking complete what follows them, by any part of its name', async () => {
  const entry = (provider: string, providerName: string, model: string) =>
    ({ key: `${provider}/${model}`, provider, providerName, model, name: model }) as never;
  const provider = completion(commands, {
    models: async () => [entry('id-1', 'Anthropic', 'claude-opus'), entry('id-2', 'My proxy', 'gpt-6')],
    levels: () => ['off', 'low', 'high'],
  });
  const suggest = async (text: string) => {
    const signal = new AbortController().signal;
    const found = await provider.getSuggestions([text], 0, text.length, { signal, force: true });
    return found?.items.map((item) => item.value);
  };
  assert.deepEqual(await suggest('/model opus'), ['anthropic/claude-opus']);
  assert.deepEqual(await suggest('/model prox'), ['my-proxy/gpt-6']);
  assert.deepEqual(await suggest('/thinking hi'), ['high'], 'only levels the model has');
});
test('/add-dir completes folders, not files', async () => {
  const text = '/add-dir s';
  const result = await completion(commands, { directory: process.cwd() }).getSuggestions(
    [text],
    0,
    text.length,
    {
      signal: new AbortController().signal,
    },
  );
  assert.deepEqual(
    result?.items.map((item) => item.value),
    ['src' + sep],
  );
});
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
test('@ completes files through Roam when fd is not installed', async (t) => {
  const { PATH, PI_CODING_AGENT_DIR } = process.env;
  t.after(() => Object.assign(process.env, { PATH, PI_CODING_AGENT_DIR: PI_CODING_AGENT_DIR ?? '' }));
  process.env.PATH = '';
  process.env.PI_CODING_AGENT_DIR = import.meta.dirname;
  const provider = completion([], {
    directory: import.meta.dirname,
    find: async () => [{ path: 'notes.md', kind: 'file' }],
  });
  const found = await provider.getSuggestions(['@no'], 0, 3, { signal: new AbortController().signal });
  assert.deepEqual(
    found?.items.map((item) => item.value),
    ['@notes.md'],
  );
});
test('@ completes files on another machine through Roam, after the skills that match', async () => {
  const provider = completion(commands, {
    skills,
    find: async (query) => {
      assert.equal(query, 'blu');
      return [
        { path: 'docs/blue print.md', kind: 'file' },
        { path: 'blue', kind: 'directory' },
      ];
    },
  });
  const text = 'see @blu';
  const found = await provider.getSuggestions([text], 0, text.length, {
    signal: new AbortController().signal,
  });
  assert.deepEqual(
    found?.items.map((item) => item.value),
    ['@blueprint', '@"docs/blue print.md"', '@blue/'],
  );
});
