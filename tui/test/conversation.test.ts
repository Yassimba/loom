import assert from 'node:assert/strict';
import test from 'node:test';
import { INPUT_ENTRY } from '@earendil-works/pi-roam/v1/harness';
import { AgentConversation } from '@earendil-works/pi-roam/v1/sessions';
import { openChat } from '../src/roam/conversation.ts';
import type { Client, Conversation, Target } from '../src/types.ts';
import { rows } from './rows.ts';

const target = { session: 's', conversation: '1' } as Target;
const user = (id: number) => ({ id, kind: 'pi.user', model: [{ role: 'user', content: String(id) }] });
const text = (text: string) => ({ type: 'text', text });

function fixture(value: unknown) {
  const calls: unknown[] = [];
  const views: Conversation[] = [];
  const errors: unknown[] = [];
  const ctx = {};
  let stop!: () => void;
  const closed = new Promise<void>((resolve) => {
    stop = resolve;
  });
  let emit: (call: unknown) => Promise<void>;
  const watch = {
    value,
    start(listener: typeof emit) {
      emit = listener;
    },
    stop() {
      calls.push('stop');
      stop();
      return closed;
    },
    closed,
  };
  const feed = {
    view: { watch: async () => watch },
    release() {
      calls.push('release');
    },
    async submit(arg: unknown, context: unknown) {
      assert.equal(context, ctx);
      calls.push(arg);
    },
    async abort(context: unknown) {
      assert.equal(context, ctx);
      calls.push('abort');
    },
    async compact(arg: unknown, context: unknown) {
      assert.equal(context, ctx);
      calls.push(arg);
    },
    async withdraw({ item }: { item: number }) {
      calls.push(['withdraw', item]);
      return item === 7 ? 'gone' : 'withdrawn';
    },
    async take({ item }: { item: number }) {
      calls.push(['take', item]);
      return item !== 9;
    },
    returned: {
      watch: async () => ({
        value: [
          { item: 8, said: 'stopped earlier', mentions: [] },
          { item: 9, said: 'taken on my phone', mentions: [] },
        ],
        stop: async () => {},
      }),
    },
    async entries(query: { order: string }) {
      calls.push(query);
      return { items: query.order === 'descending' ? [user(1), user(2)] : [user(4)], more: false };
    },
  };
  const client = {
    ctx,
    person: 'me',
    host: {
      async get(contract: unknown, params: unknown) {
        assert.equal(contract, AgentConversation);
        assert.deepEqual(params, target);
        return feed;
      },
    },
  } as unknown as Client;
  return {
    calls,
    errors,
    feed,
    latest: () => views.at(-1)!,
    open: () =>
      openChat(
        client,
        target,
        (now) => views.push(now),
        (error) => errors.push(error),
      ),
    async push(value: unknown) {
      watch.value = value;
      await emit({ kind: 'value', value });
    },
    failed: (error: unknown) => emit({ kind: 'failed', error }),
  };
}

test('replaces streaming work with committed messages, hiding sender and mention payloads', async () => {
  const f = fixture(null);
  const chat = await f.open();
  assert.equal(f.latest().canSend, false);
  const prompt = {
    id: 1,
    kind: INPUT_ENTRY,
    data: { author: { kind: 'person' }, mentions: [{ blocks: 1 }] },
    model: [{ role: 'user', content: [text('sender'), text('hello'), text('payload')] }],
  };
  const args = { path: 'a' };
  const message = {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: 'plan' },
      { type: 'thinking', thinking: 'hidden', redacted: true },
      { type: 'toolCall', id: 'c1', name: 'read', arguments: args },
    ],
  };
  await f.push({
    entries: [prompt],
    docs: {
      'pi.live': { run: {}, generation: { message } },
      'pi.inbox': { items: [{ mode: 'steer', content: 'next' }] },
    },
  });
  const { items, busy, queued } = rows(f.latest());
  assert.deepEqual([items, busy], [[{ kind: 'user', text: 'hello' }], true]);
  assert.deepEqual(queued, { steer: ['next'], followUp: [] });
  assert.deepEqual([f.latest().canSend, f.latest().canStop], [true, true]);
  assert.deepEqual(f.latest().live.generation?.message, message);
  const call = { id: 2, kind: 'pi.assistant', model: [message] };
  const result = {
    role: 'toolResult',
    toolCallId: 'c1',
    toolName: 'read',
    content: [text('result')],
    isError: false,
    durationMs: 200,
  };
  const orphan = { ...result, toolCallId: 'older' };
  await f.push({
    before: 1,
    entries: [call],
    docs: { 'pi.live': { run: {} } },
  });
  await f.push({
    before: 2,
    entries: [
      {
        id: 3,
        kind: 'pi.tool-result',
        model: [result, orphan],
      },
      { id: 4, kind: 'pi.assistant', model: [{ role: 'assistant', content: [text('done')] }] },
    ],
    docs: {},
  });
  assert.equal(rows(f.latest()).busy, false);
  assert.deepEqual(
    rows(f.latest()).items.map(({ kind, text }) => [kind, text]),
    [
      ['user', 'hello'],
      ['thinking', 'plan'],
      ['thinking', 'hidden'],
      ['call', 'read {"path":"a"}'],
      ['result', 'result'],
      ['result', 'result'],
      ['assistant', 'done'],
    ],
  );
  chat.close();
});

test('loads what came before when it opens, and what it missed since in its place', async () => {
  const f = fixture({ before: 2, entries: [user(3)], docs: {} });
  const chat = await f.open();
  await f.push({ before: 4, entries: [user(5)], docs: {} });
  assert.deepEqual(f.calls, [
    { maxEntry: 2, order: 'descending', limit: 100 },
    { minEntry: 4, maxEntry: 4, order: 'ascending', limit: 100 },
  ]);
  assert.deepEqual(
    rows(f.latest()).items.map((i) => i.text),
    ['1', '2', '3', '4', '5'],
  );
  chat.close();
});

test('sends the caller request ID, reports failed updates and closes without aborting', async () => {
  const f = fixture({ entries: [], docs: {} });
  const chat = await f.open();
  await chat.submit('hello', 'retry-id');
  await chat.compact('keep the API decisions');
  assert.equal(await chat.abort(), 'stopped earlier', 'what a stop took from the queue comes back');
  await f.failed('offline');
  assert.equal(f.latest().canSend, false);
  await f.push({ entries: [], docs: {} });
  chat.close();
  chat.close();
  await f.push(null);
  assert.deepEqual(f.errors, ['offline']);
  assert.deepEqual(f.calls, [
    { parts: ['hello'], requestId: 'retry-id', whenBusy: 'steer' },
    { instructions: 'keep the API decisions' },
    'abort',
    ['take', 8],
    ['take', 9],
    'stop',
    'release',
  ]);
  assert.equal(f.latest().canSend, true);
});

test('command output goes first in a message, and an @ in it names nothing', async () => {
  const f = fixture({ entries: [], docs: {} });
  const chat = await f.open();
  const known = { skills: [{ name: 'blueprint', description: '' }] };
  const commandOutput = 'Ran `npm ls`\n```\n@blueprint @types/node\n```';
  await chat.submit('see @blueprint', 'id', known, undefined, commandOutput);
  const { parts } = f.calls[0] as { parts: unknown[] };
  assert.deepEqual(parts.slice(0, 2), [commandOutput + '\n\n', 'see ']);
  assert.equal((parts[2] as { label: string }).label, 'blueprint');
  chat.close();
});

test('honors read-only and missing read grants', async () => {
  const f = fixture({ entries: [], docs: {} });
  Reflect.deleteProperty(f.feed, 'submit');
  Reflect.deleteProperty(f.feed, 'abort');
  const chat = await f.open();
  assert.equal(f.latest().canSend, false);
  assert.equal(f.latest().canStop, false);
  await assert.rejects(chat.submit('no', 'id'), /cannot send/);
  chat.close();
  Reflect.deleteProperty(f.feed, 'view');
  await assert.rejects(f.open(), /cannot read/);
  assert.deepEqual(f.calls, ['stop', 'release', 'release']);
});

test('a follow-up keeps its mode, and dequeue returns only my own messages that really left the queue', async () => {
  const mine = { kind: INPUT_ENTRY, data: { author: { kind: 'person', person: 'me', name: 'Me' } } };
  const theirs = { kind: INPUT_ENTRY, data: { author: { kind: 'person', person: 'other', name: 'Sam' } } };
  const f = fixture({
    entries: [],
    docs: {
      'pi.live': { run: {} },
      'pi.inbox': {
        items: [
          { id: 4, mode: 'followUp', content: 'after this', entry: mine },
          { id: 5, mode: 'steer', content: 'not mine', entry: theirs },
          { id: 6, mode: 'steer', content: 'steer now', entry: mine },
          { id: 7, mode: 'steer', content: 'already running', entry: mine },
          { id: 3, mode: 'write', entry: {} },
        ],
      },
    },
  });
  const chat = await f.open();
  await chat.submit('later', 'id', undefined, 'followUp');
  assert.deepEqual(f.calls.at(-1), { parts: ['later'], requestId: 'id', whenBusy: 'followUp' });
  assert.equal(await chat.dequeue(), 'steer now\n\nafter this\n\nstopped earlier');
  assert.deepEqual(f.calls.slice(-5), [
    ['withdraw', 6],
    ['withdraw', 7],
    ['withdraw', 4],
    ['take', 8],
    ['take', 9],
  ]);
  chat.close();
});

test('Escape ends the agent’s run, or a compaction that runs on its own', async () => {
  const doing = (live: object) => ({ entries: [], docs: { 'pi.live': live } });
  const background = { taskId: 4, trigger: 'threshold', blocking: false };
  const f = fixture(doing({ run: {}, compactions: [background] }));
  Object.assign(f.feed, {
    cancelCompaction: async (arg: unknown) => void f.calls.push(['cancel', arg]),
  });
  const chat = await f.open();
  const asked = () =>
    f.calls.filter((call) => call === 'abort' || (Array.isArray(call) && call[0] === 'cancel'));
  await chat.abort();
  assert.deepEqual(asked(), ['abort']);
  await f.push(doing({ compactions: [background] }));
  await chat.abort();
  assert.deepEqual(asked().at(-1), ['cancel', { task: 4 }]);
  chat.close();
});

test('a tool’s picture is fetched when it is to be drawn', async () => {
  const ref = { kind: 'entry', entry: 2, message: 0, part: 1 };
  const result = {
    role: 'toolResult',
    toolCallId: 'c1',
    toolName: 'read',
    content: [text('Read image'), { type: 'image', mimeType: 'image/png', ref, width: 1, height: 1 }],
    isError: false,
  };
  const f = fixture({ entries: [user(1), { id: 2, kind: 'pi.tool-result', model: [result] }], docs: {} });
  const asked: unknown[] = [];
  const image = async (ref: unknown) => {
    asked.push(ref);
    return new Uint8Array([1, 2, 3]);
  };
  Object.assign(f.feed, { image });
  const chat = await f.open();
  const shown = rows(f.latest()).items.at(-1)!.result!;
  assert.deepEqual(asked, [], 'opening asks for none');
  const drawn = await chat.pictured(shown);
  assert.deepEqual(drawn.content[1], { type: 'image', mimeType: 'image/png', data: 'AQID' });
  assert.deepEqual(asked, [ref]);
  Object.assign(f.feed, { image: async () => Promise.reject(Error('gone')) });
  assert.equal(await chat.pictured(shown), shown, 'without its bytes the picture stays a word');
  chat.close();
});

test('what I said is recalled oldest first, without other people’s messages', async () => {
  const by = (id: number, person: string) => ({
    ...user(id),
    kind: INPUT_ENTRY,
    data: { author: { kind: 'person', person, name: person } },
  });
  const chat = await fixture({ entries: [by(1, 'me'), by(2, 'other'), by(3, 'me')], docs: {} }).open();
  assert.deepEqual(chat.said(), ['1', '3']);
  chat.close();
});

test('usage sums Roam’s ledger', async () => {
  const used = (input: number) => ({
    input,
    output: 10,
    cacheRead: 5,
    cacheWrite: 1,
    totalTokens: input + 16,
  });
  const ledger = { models: { 'a/one': used(300), 'b/two': used(100) }, tools: { search: used(7) } };
  const f = fixture({ entries: [user(1)], docs: { 'pi.usage': ledger } });
  const chat = await f.open();
  const total = { input: 407, output: 30, cacheRead: 15, cacheWrite: 3, totalTokens: 455 };
  assert.deepEqual(f.latest().usage, total);
  chat.close();
});

test('queued messages wait apart from the conversation, a compaction keeps its summary and what it held', async () => {
  const reply = { role: 'assistant', content: [text('long answer')], usage: { totalTokens: 52_000 } };
  const wrapped =
    'The conversation history before this point was compacted into the following summary:\n\n<summary>\nWhat mattered.\n</summary>';
  const f = fixture({
    entries: [
      user(1),
      { id: 2, kind: 'pi.assistant', model: [reply] },
      {
        id: 3,
        kind: 'pi.compaction',
        data: { reason: 'manual' },
        model: [{ role: 'user', content: wrapped }],
      },
    ],
    docs: {
      'pi.live': { run: {}, compactions: [{ taskId: 1, trigger: 'threshold', blocking: true }] },
      'pi.inbox': {
        items: [
          { id: 8, mode: 'followUp', content: 'after' },
          { id: 9, mode: 'steer', content: 'now' },
          { id: 7, mode: 'write', entry: {} },
        ],
      },
    },
  });
  const chat = await f.open();
  const { items, queued } = rows(f.latest());
  assert.deepEqual(items.at(-1), { kind: 'compaction', text: 'What mattered.' });
  assert.deepEqual(queued, { steer: ['now'], followUp: ['after'] });
  assert.deepEqual(
    f
      .latest()
      .said.map(
        (entry) => `${entry.id} ${entry.type === 'message' ? entry.message.role : entry.tokensBefore}`,
      ),
    ['1.0 user', '2.0 assistant', '3 52000'],
  );
  chat.close();
});
