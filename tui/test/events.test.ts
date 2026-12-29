import assert from 'node:assert/strict';
import test from 'node:test';
import { fill, Replay, type Told } from '../src/events.ts';
import { SessionManager } from '../src/pi.ts';
import type { Conversation, Outline, ToolResult } from '../src/types.ts';

const at = { type: 'message' as const, timestamp: '' };
const user = (id: string, content: string, from?: object) =>
  ({ ...at, id, message: { role: 'user', content }, ...(from && { from }) }) as Outline;
const reply = (id: string, ...content: object[]) =>
  ({ ...at, id, message: { role: 'assistant', content, stopReason: 'stop' } }) as unknown as Outline;
const result = (id: string, text: string) =>
  ({
    ...at,
    id,
    message: {
      role: 'toolResult',
      toolCallId: 'c1',
      toolName: 'bash',
      content: [{ type: 'text', text }],
      isError: false,
    },
  }) as unknown as Outline;
const text = (text: string) => ({ type: 'text', text });
const call = { type: 'toolCall', id: 'c1', name: 'bash', arguments: { command: 'ls' } };

function replay(said: Outline[] = [], live: object = {}) {
  const told: Told[] = [];
  const tell = async (event: Told) => void told.push(event);
  const it = new Replay(said, live, { tell, pictured: async (message: ToolResult) => message });
  let all = said;
  const queued = { steer: [] as string[], followUp: [] as string[] };
  return {
    /** Roam's next value: what is new in it, and what the agent does. Answers the events. */
    async change(live: object, ...more: Outline[]) {
      all = [...all, ...more];
      told.length = 0;
      await it.change({ said: all, live, queued, canSend: true, canStop: true } as Conversation);
      return told.filter(({ type }) => type !== 'queue');
    },
  };
}
const types = (events: Told[]) => events.map(({ type }) => type);

test('a run in Roam is a run of Pi’s agent: message, reply as it grows, tool, reply, end', async () => {
  const { change } = replay();
  const run = {};
  assert.deepEqual(types(await change({ run }, user('1.0', 'hello'))), [
    'agent_start',
    'turn_start',
    'message_start',
    'message_end',
  ]);
  const growing = { run, generation: { message: { role: 'assistant', content: [text('I w')] } } };
  assert.deepEqual(types(await change(growing)), ['message_start', 'message_update']);
  assert.deepEqual(types(await change(growing)), ['message_update'], 'it goes on in the same message');
  const calling = await change({ run }, reply('2.0', text('I will'), call));
  assert.deepEqual(types(calling), ['message_update', 'message_end', 'tool_execution_start']);
  const slot = { callId: 'c1', name: 'bash', status: 'running', output: 'half' };
  const [update] = await change({ run, tools: [slot] });
  assert.deepEqual(update.type === 'tool_execution_update' && [update.args, update.partialResult.content], [
    { command: 'ls' },
    [text('half')],
  ]);
  const done = await change({ run }, result('3.0', '<harness>\n[error] Cut short\n</harness>'));
  assert.deepEqual(types(done), ['tool_execution_end', 'message_start', 'message_end']);
  assert.deepEqual(done[0].type === 'tool_execution_end' && done[0].result.content, [text('Cut short')]);
  assert.deepEqual(types(await change({}, reply('4.0', text('done')))), [
    'turn_end',
    'message_start',
    'message_update',
    'message_end',
    'turn_end',
    'agent_end',
    'settled',
  ]);
  assert.deepEqual(types(await change({})), [], 'the same again says nothing');
});

test('a session that opens while a tool runs knows what it was called with', async () => {
  const { change } = replay([user('1.0', 'go'), reply('2.0', call)]);
  const slot = { callId: 'c1', name: 'bash', status: 'running', output: '' };
  const events = await change({ run: {}, tools: [slot] });
  assert.deepEqual(types(events), [
    'agent_start',
    'turn_start',
    'tool_execution_start',
    'tool_execution_update',
  ]);
  assert.deepEqual(events[2].type === 'tool_execution_start' && events[2].args, { command: 'ls' });
});

test('what ended or failed before a session opened is not told again; a new failure is, once', async () => {
  const runFailure = { reason: 'no_model' };
  const { change } = replay([user('1.0', 'go')], { runFailure });
  assert.deepEqual(await change({ runFailure }), []);
  await change({ run: {} });
  const failed = await change({ runFailure: { reason: 'model_error', detail: 'Overloaded' } });
  assert.deepEqual(failed[0], { type: 'error', text: 'Overloaded' });
  assert.deepEqual(types(failed.slice(1)), ['agent_end', 'settled']);
  assert.deepEqual(await change({ runFailure: { reason: 'model_error', detail: 'Overloaded' } }), []);
});

test('a compaction starts, and ends with its summary or with why there is none', async () => {
  const { change } = replay();
  const compactions = [{ taskId: 1, trigger: 'manual' }];
  assert.deepEqual(await change({ compactions }), [{ type: 'compaction_start', reason: 'manual' }]);
  const entry: Outline = { type: 'compaction', id: '9', timestamp: '', summary: 'Short.', tokensBefore: 7 };
  assert.deepEqual(await change({}, entry), [
    { type: 'compaction_end', summary: { text: 'Short.', tokensBefore: 7 } },
  ]);
  await change({ compactions });
  assert.deepEqual(await change({ compactionFailure: { error: 'No room' } }), [
    { type: 'compaction_end', failed: 'No room' },
  ]);
  const beside = { run: {}, compactions: [{ taskId: 2, trigger: 'threshold', blocking: false }] };
  assert.deepEqual(
    types(await change(beside)),
    ['agent_start', 'turn_start'],
    'the agent works on meanwhile',
  );
});

test('a conversation fills a session file of Pi’s, safe to print, with a subagent’s report as Loom’s own', async () => {
  const file = SessionManager.inMemory('/work');
  const from = { kind: 'subagent', name: 'scout', outcome: 'answered' };
  const said = [
    { type: 'compaction', id: '0', timestamp: '', summary: 'Before.', tokensBefore: 5 } as Outline,
    user('1.0', 'look \x1b[31maround\x07'),
    user('2.0', 'Found it', from),
    reply('3.0', text('Thanks')),
  ];
  await fill(file, said, async (message) => message);
  const entries = file.getEntries().map((entry) => {
    if (entry.type === 'compaction') return entry.summary;
    if (entry.type === 'custom_message') return [entry.customType, entry.content, entry.details];
    return entry.type === 'message' && (entry.message as { content: unknown }).content;
  });
  assert.deepEqual(entries, [
    'Before.',
    'look around ',
    ['loom.subagent', 'Found it', { name: 'scout', outcome: 'answered' }],
    [text('Thanks')],
  ]);
});
