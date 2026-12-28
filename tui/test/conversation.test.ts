import assert from 'node:assert/strict';
import test from 'node:test';
import { INPUT_ENTRY } from '@earendil-works/pi-roam/v1/harness';
import { AgentConversation } from '@earendil-works/pi-roam/v1/sessions';
import { openChat } from '../src/roam/conversation.ts';
import type { Client, Target, View } from '../src/types.ts';

const target = { session: 's', conversation: '1' } as Target;
const user = (id: number) => ({ id, kind: 'pi.user', model: [{ role: 'user', content: String(id) }] });
const text = (text: string) => ({ type: 'text', text });

function fixture(value: unknown) {
  const calls: unknown[] = [];
  const views: View[] = [];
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
    open: (images = false) =>
      openChat(
        client,
        target,
        (view) => views.push(view),
        (error) => errors.push(error),
        () => images,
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
  assert.deepEqual(f.latest(), {
    busy: true,
    canSend: true,
    canStop: true,
    usage: {
      total: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { total: 0 } },
    },
    compacting: undefined,
    queued: [{ mode: 'steer', text: 'next' }],
    items: [
      { kind: 'user', text: 'hello', id: '1:0' },
      { kind: 'thinking', text: 'plan' },
      { kind: 'tool', title: 'read', text: '{"path":"a"}', tool: { id: 'c1', args } },
    ],
  });
  const call = { id: 2, kind: 'pi.assistant', model: [message] };
  const slot = { callId: 'c1', name: 'read', status: 'running', output: 'partial' };
  const nested = { callId: 'c1/1', name: 'bash', status: 'running', arguments: { command: 'ls' } };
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
    docs: { 'pi.live': { run: {}, tools: [slot], nestedTools: [nested] } },
  });
  assert.deepEqual(
    f
      .latest()
      .items.slice(2)
      .map((i) => i.tool),
    [
      { id: 'c1', args, live: slot },
      { id: 'c1/1', args: nested.arguments, live: nested },
    ],
    'progress joins its call; a nested call gets its own row while it runs',
  );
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
  assert.equal(f.latest().busy, false);
  assert.deepEqual(
    f.latest().items.map((i) => i.text),
    ['hello', 'plan', '{"path":"a"}', 'result', 'done'],
  );
  assert.deepEqual(
    f.latest().items.flatMap((i) => i.tool ?? []),
    [
      { id: 'c1', args, result },
      { id: 'older', args: {}, result: orphan },
    ],
  );
  chat.close();
});

test('pages in chronological order and repairs a skipped window', async () => {
  const f = fixture({ before: 2, entries: [user(3)], docs: {} });
  const chat = await f.open();
  await chat.earlier();
  await f.push({ before: 4, entries: [user(5)], docs: {} });
  await chat.earlier();
  assert.deepEqual(f.calls, [
    { maxEntry: 2, order: 'descending', limit: 100 },
    { minEntry: 4, maxEntry: 4, order: 'ascending', limit: 100 },
  ]);
  assert.deepEqual(
    f.latest().items.map((i) => i.text),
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
  await assert.rejects(chat.submit('no', 'id'), /Cannot send/);
  chat.close();
  Reflect.deleteProperty(f.feed, 'view');
  await assert.rejects(f.open(), /Cannot read/);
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

test('a compaction shows while it is what the agent does, and Escape ends one that runs on its own', async () => {
  const doing = (live: object) => ({ entries: [], docs: { 'pi.live': live } });
  const background = { taskId: 4, trigger: 'threshold', blocking: false };
  const f = fixture(doing({ run: {}, compactions: [background] }));
  Object.assign(f.feed, {
    cancelCompaction: async (arg: unknown) => void f.calls.push(['cancel', arg]),
  });
  const chat = await f.open();
  assert.equal(f.latest().compacting, undefined, 'the agent works on meanwhile');
  await chat.abort();
  assert.equal(f.calls[0], 'abort');
  await f.push(doing({ compactions: [background] }));
  assert.equal(f.latest().compacting, 'threshold');
  await chat.abort();
  assert.deepEqual(f.calls[3], ['cancel', { task: 4 }]);
  chat.close();
});

test('a tool’s picture is fetched once its place in the conversation is known', async () => {
  const ref = { kind: 'entry', entry: 2, message: 0, part: 1 };
  const result = {
    role: 'toolResult',
    toolCallId: 'c1',
    toolName: 'read',
    content: [text('Read image'), { type: 'image', mimeType: 'image/png', ref, width: 1, height: 1 }],
    isError: false,
  };
  const feed = () => ({ entries: [user(1), { id: 2, kind: 'pi.tool-result', model: [result] }], docs: {} });
  const asked: unknown[] = [];
  const picture = () => {
    const f = fixture(feed());
    const image = async (ref: unknown) => {
      asked.push(ref);
      return new Uint8Array([1, 2, 3]);
    };
    Object.assign(f.feed, { image });
    return f;
  };
  const plain = await picture().open();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(asked, [], 'a terminal without pictures asks for none');
  plain.close();

  const g = picture();
  const chat = await g.open(true);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const shown = () => g.latest().items.at(-1)!.tool!.result!;
  assert.deepEqual(shown().content[1], { type: 'image', mimeType: 'image/png', data: 'AQID' });
  const before = shown();
  await g.push(feed());
  assert.equal(shown(), before, 'an unchanged picture is not drawn again');
  assert.deepEqual(asked, [ref]);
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

test('usage sums Roam’s ledger, and the context size is the newest reply’s until a compaction hides it', async () => {
  const used = (input: number, cost: number) => ({
    input,
    output: 10,
    cacheRead: 5,
    cacheWrite: 1,
    totalTokens: input + 16,
    cost: { total: cost },
  });
  const reply = (id: number, input: number) => ({
    id,
    kind: 'pi.assistant',
    model: [{ role: 'assistant', content: [text('ok')], usage: used(input, 0.01) }],
  });
  const ledger = {
    models: { 'a/one': used(300, 0.5), 'b/two': used(100, 0.25) },
    tools: { search: used(7, 0.05) },
  };
  const f = fixture({ entries: [user(1), reply(2, 100), reply(3, 200)], docs: { 'pi.usage': ledger } });
  const chat = await f.open();
  const first = f.latest().usage!;
  assert.deepEqual(first.total, {
    input: 407,
    output: 30,
    cacheRead: 15,
    cacheWrite: 3,
    totalTokens: 455,
    cost: { total: 0.8 },
  });
  assert.equal(first.last?.totalTokens, 216, 'the newest reply says how full the context is');

  await f.push({
    before: 3,
    entries: [{ id: 4, kind: 'pi.compaction', model: [] }],
    docs: { 'pi.usage': ledger },
  });
  assert.equal(f.latest().usage?.last, undefined, 'after a compaction the size is unknown');
  assert.equal(f.latest().usage?.total.cost.total, 0.8);

  await f.push({ before: 4, entries: [reply(5, 50)], docs: { 'pi.usage': { ...ledger, tools: {} } } });
  assert.equal(f.latest().usage?.last?.totalTokens, 66);
  assert.equal(f.latest().usage?.total.input, 400);

  const stopped = { role: 'assistant', content: [], stopReason: 'aborted', usage: used(0, 0) };
  await f.push({ before: 5, entries: [{ id: 6, kind: 'pi.assistant', model: [stopped] }], docs: {} });
  assert.equal(f.latest().usage?.last?.totalTokens, 66, 'a stopped reply says nothing of the size');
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
  const view = f.latest();
  assert.deepEqual(view.items.at(-1), {
    kind: 'compaction',
    text: 'What mattered.',
    tokens: 52_000,
    id: '3:0',
  });
  assert.deepEqual(view.queued, [
    { mode: 'steer', text: 'now' },
    { mode: 'followUp', text: 'after' },
  ]);
  assert.equal(view.compacting, 'threshold');
  assert.ok(!view.items.some((item) => item.text === 'now' || item.text === 'after'));

  assert.deepEqual(
    chat
      .outline()
      .map((entry) =>
        entry.type === 'message'
          ? `${entry.id} ${entry.message.role}`
          : `${entry.id} ${entry.type} ${entry.tokensBefore}`,
      ),
    ['1.0 user', '2.0 assistant', '3 compaction 52000'],
  );
  chat.close();
});
