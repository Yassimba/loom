import type { AgentEvent } from '@earendil-works/pi-agent-core';
import type { AssistantMessage, ToolResultMessage } from '@earendil-works/pi-ai';
import type { SessionManager } from './pi.ts';
import { failure } from './roam/failure.ts';
import { clean } from './text.ts';
import type { Conversation, Outline, ToolResult } from './types.ts';

/** What Pi's agent would have told, and what only Roam tells. */
export type Told =
  | AgentEvent
  | { type: 'compaction_start'; reason: 'manual' | 'threshold' | 'overflow' }
  | { type: 'compaction_end'; summary?: { text: string; tokensBefore: number }; failed?: string }
  | { type: 'queue'; steer: string[]; followUp: string[] }
  | { type: 'error'; text: string }
  | { type: 'settled' };

type Listener = {
  tell(event: Told): Promise<void>;
  /** A tool result with its pictures. */
  pictured(message: ToolResult): Promise<ToolResult>;
};

/** An entry as a message of Pi's. What a subagent reports is one of Loom's own, which src/loom.ts draws. */
function messageOf({ message, from }: Extract<Outline, { type: 'message' }>) {
  const shown = clean(message);
  if (shown.role === 'toolResult') return { ...shown, content: withoutTags(shown.content) };
  if (from?.kind !== 'subagent' || shown.role !== 'user') return shown;
  const { name, outcome } = from;
  return {
    role: 'custom' as const,
    customType: 'loom.subagent',
    content: shown.content as string,
    display: true,
    details: { name, outcome },
    timestamp: shown.timestamp,
  };
}
type Shown = ReturnType<typeof messageOf>;

/** Writes the conversation so far into a session file of Pi's. */
export async function fill(file: SessionManager, said: Outline[], pictured: Listener['pictured']) {
  const messages = await Promise.all(
    said.map((entry) =>
      entry.type === 'message' && entry.message.role === 'toolResult'
        ? pictured(entry.message).then((message) => ({ ...entry, message }))
        : entry,
    ),
  );
  for (const entry of messages) {
    if (entry.type === 'compaction') file.appendCompaction(clean(entry.summary), null, entry.tokensBefore);
    else append(file, messageOf(entry));
  }
}

function append(file: SessionManager, message: Shown) {
  if (message.role === 'custom')
    file.appendCustomMessageEntry(message.customType, message.content, message.display, message.details);
  else file.appendMessage(message as Parameters<SessionManager['appendMessage']>[0]);
}

/**
 * Tells a conversation in Roam as the events of an agent of Pi's: each change of the whole becomes what is new in it.
 * It keeps its place over a lost connection.
 */
export class Replay {
  readonly #listener: Listener;
  readonly #known: Set<string>;
  /** What the running tools were called with, by their calls. */
  readonly #calls = new Map<string, { name: string; args: unknown }>();
  readonly #started = new Set<string>();
  #running = false;
  #writing = false;
  #reply: AssistantMessage | undefined;
  #results: ToolResultMessage[] = [];
  #compacting: 'manual' | 'threshold' | 'overflow' | undefined;
  #waiting = '';
  #failure: string | undefined;

  /** `said` is what the session file already holds. */
  constructor(said: Outline[], live: Conversation['live'], listener: Listener) {
    this.#listener = listener;
    this.#known = new Set(said.map(({ id }) => id));
    for (const entry of said) if (entry.type === 'message') this.#remember(entry.message);
    // Why a run failed that ended before the session was opened is in the conversation above.
    this.#failure = JSON.stringify(live.runFailure);
  }

  #remember(message: Extract<Outline, { type: 'message' }>['message']) {
    if (message.role !== 'assistant') return;
    for (const part of message.content)
      if (part.type === 'toolCall')
        this.#calls.set(part.id, { name: part.name, args: clean(part.arguments) });
  }

  async change({ said, live, queued }: Conversation) {
    const { tell } = this.#listener;
    const waiting = JSON.stringify(queued);
    if (waiting !== this.#waiting) await tell({ type: 'queue', ...queued });
    this.#waiting = waiting;
    if (live.run && !this.#running) {
      this.#running = true;
      this.#told = '';
      await tell({ type: 'agent_start' });
      await tell({ type: 'turn_start' });
    }
    for (const entry of said) {
      if (this.#known.has(entry.id)) continue;
      this.#known.add(entry.id);
      await this.#entry(entry);
    }
    const writing = live.generation?.message as AssistantMessage | undefined;
    if (writing) await this.#write(clean(writing));
    if (live.generation?.retry) await this.#fail(`Trying again: ${live.generation.retry.error}`);
    for (const slot of live.tools ?? []) {
      if (slot.status === 'done' || slot.status === 'pending') continue;
      const { args, name } = await this.#start(slot.callId, slot.name);
      const parked = slot.status === 'sleeping' || slot.status === 'waiting' ? slot.status : '';
      const partialResult = clean({
        content: [{ type: 'text', text: slot.output || parked }],
        details: slot.details,
      });
      await tell({
        type: 'tool_execution_update',
        toolCallId: slot.callId,
        toolName: name,
        args,
        partialResult,
      });
    }
    await this.#compaction(live);
    if (live.run) return;
    const ended = JSON.stringify(live.runFailure);
    if (live.runFailure && ended !== this.#failure) {
      const why = failure(live.runFailure);
      if (why && why !== this.#reply?.errorMessage) await this.#fail(why);
    }
    this.#failure = ended;
    if (!this.#running) return;
    this.#running = false;
    await this.#endTurn();
    this.#writing = false;
    this.#started.clear();
    await tell({ type: 'agent_end', messages: [] });
    await tell({ type: 'settled' });
    // Pi takes the word for it away with the run.
    if (this.#compacting) await tell({ type: 'compaction_start', reason: this.#compacting });
  }

  async #compaction(live: Conversation['live']) {
    const { tell } = this.#listener;
    // One in the background, while the agent goes on working, needs no word.
    const now = live.compactions?.find((c) => c.blocking || c.trigger === 'manual' || !live.run);
    if (now && !this.#compacting) await tell({ type: 'compaction_start', reason: now.trigger });
    // With a summary, its entry has told the end.
    if (!now && this.#compacting)
      await tell({
        type: 'compaction_end',
        failed: live.compactionFailure?.error,
      });
    this.#compacting = now?.trigger;
  }

  #told = '';
  async #fail(text: string) {
    if (text !== this.#told) await this.#listener.tell({ type: 'error', text: clean(text) });
    this.#told = text;
  }

  async #entry(entry: Outline) {
    const { tell, pictured } = this.#listener;
    if (entry.type === 'compaction') {
      this.#compacting = undefined;
      const { summary: text, tokensBefore } = entry;
      return tell({ type: 'compaction_end', summary: { text: clean(text), tokensBefore } });
    }
    this.#remember(entry.message);
    const message = messageOf(entry);
    if (message.role === 'assistant') {
      await this.#endTurn();
      await this.#write(message);
      await tell({ type: 'message_end', message });
      this.#writing = false;
      this.#reply = message;
      for (const part of message.content) if (part.type === 'toolCall') await this.#start(part.id, part.name);
      return;
    }
    if (message.role === 'toolResult') {
      const result = message.content.some((part) => part.type === 'image')
        ? ({ ...message, ...(await pictured(message)) } as ToolResultMessage)
        : (message as ToolResultMessage);
      const { toolCallId, content, details, isError } = result;
      const { name } = await this.#start(toolCallId, message.toolName);
      const durationMs = 'durationMs' in result ? (result.durationMs as number) : undefined;
      await tell({
        type: 'tool_execution_end',
        toolCallId,
        toolName: name,
        result: { content, details },
        isError,
        ...(durationMs !== undefined && { durationMs }),
      } as AgentEvent);
      this.#results.push(result);
    }
    await tell({ type: 'message_start', message } as AgentEvent);
    await tell({ type: 'message_end', message } as AgentEvent);
  }

  async #write(message: AssistantMessage) {
    const { tell } = this.#listener;
    if (!this.#writing) await tell({ type: 'message_start', message });
    this.#writing = true;
    // Roam sends the reply as it is now, not what was added to it.
    const assistantMessageEvent = {
      type: 'text_delta',
      contentIndex: 0,
      delta: '',
      partial: message,
    } as const;
    await tell({ type: 'message_update', message, assistantMessageEvent });
  }

  async #start(id: string, toolName: string) {
    const call = this.#calls.get(id) ?? { name: toolName, args: {} };
    if (!this.#started.has(id)) {
      this.#started.add(id);
      await this.#listener.tell({
        type: 'tool_execution_start',
        toolCallId: id,
        toolName: call.name,
        args: call.args,
      });
    }
    return call;
  }

  async #endTurn() {
    if (this.#reply)
      await this.#listener.tell({ type: 'turn_end', message: this.#reply, toolResults: this.#results });
    this.#reply = undefined;
    this.#results = [];
  }
}

/** Roam ends a result with its notices in `<harness>` tags for the model. People need only the text. */
function withoutTags(content: ToolResultMessage['content']) {
  const last = content.at(-1);
  const notices = last?.type === 'text' && last.text.match(/^<harness>\n([\s\S]*)\n<\/harness>$/)?.[1];
  if (!notices) return content;
  return [...content.slice(0, -1), { type: 'text' as const, text: notices.replace(/^\[error\] /gm, '') }];
}
