import { type Known, parts } from './skills.ts';
import {
  ConversationTranscript,
  type ConversationView,
  type EntryRecord,
  type InboxState,
  type LiveState,
  type TranscriptView,
  type UsageState,
  type UserInput,
} from '@earendil-works/pi-durable';
import { inputAuthor, saidParts } from '@earendil-works/pi-roam/v1/harness';
import { AgentConversation, ChatEntry, type ImageRef } from '@earendil-works/pi-roam/v1/sessions';
import type { Client, Conversation, Outline, Target, ToolResult, Usage } from '../types.ts';

function words(content: UserInput, entry?: Pick<EntryRecord, 'kind' | 'data'>) {
  if (typeof content === 'string') return content;
  const parts = inputAuthor(entry) ? saidParts(content, entry) : content;
  return parts.map((part) => (part.type === 'text' ? part.text : '[image]')).join('\n');
}

const imageRef = (part: object) => ('ref' in part ? (part.ref as ImageRef) : undefined);

/** A compaction's summary without the words Durable wraps it in for the model. */
function summary(entry: EntryRecord) {
  const [message] = entry.model ?? [];
  const text = message?.role === 'user' ? words(message.content) : '';
  return text.match(/<summary>\n?([\s\S]*?)\n?<\/summary>/)?.[1] ?? text;
}

/** Roam's documents about a conversation, which its view leaves untyped. */
function docsOf(view: TranscriptView | undefined) {
  const docs = view?.docs ?? {};
  return {
    live: (docs['pi.live'] ?? {}) as LiveState,
    inbox: ((docs['pi.inbox'] as InboxState | undefined)?.items ?? []) as InboxState['items'],
    usage: docs['pi.usage'] as UsageState | undefined,
  };
}

/** The messages that wait for the agent, those it takes first in front. */
function queued(inbox: InboxState['items']): Conversation['queued'] {
  const of = (mode: 'steer' | 'followUp') =>
    inbox.flatMap((item) => (item.mode === mode ? [words(item.content, item.entry)] : []));
  return { steer: of('steer'), followUp: of('followUp') };
}

function contextUsage(entry: EntryRecord, before: Usage | undefined): Usage | undefined {
  if (entry.kind === 'pi.compaction' || entry.kind === 'pi.reset') return undefined;
  // A reply cut short reports no size of its own.
  const reply = entry.model?.findLast(
    (m) => m.role === 'assistant' && m.stopReason !== 'aborted' && m.stopReason !== 'error',
  );
  return reply?.role === 'assistant' ? (reply.usage ?? before) : before;
}

function used(ledger: UsageState | undefined): Usage {
  const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
  for (const usage of [...Object.values(ledger?.models ?? {}), ...Object.values(ledger?.tools ?? {})]) {
    total.input += usage.input;
    total.output += usage.output;
    total.cacheRead += usage.cacheRead;
    total.cacheWrite += usage.cacheWrite;
    total.totalTokens += usage.totalTokens;
  }
  return total;
}

/** Entries in the shape of Pi's own session entries. */
export function outline(entries: readonly EntryRecord[]): Outline[] {
  const nodes: Outline[] = [];
  let last: Usage | undefined;
  for (const entry of entries) {
    const first = entry.model?.[0];
    const at = (first && 'timestamp' in first && first.timestamp) || 0;
    const timestamp = new Date(at).toISOString();
    const id = String(entry.id);
    const tokensBefore = last?.totalTokens ?? 0;
    last = contextUsage(entry, last);
    if (entry.kind === 'pi.compaction')
      nodes.push({ type: 'compaction', id, timestamp, summary: summary(entry), tokensBefore });
    else if (entry.kind === 'pi.reset')
      nodes.push({ type: 'compaction', id, timestamp, summary: 'The context was reset.', tokensBefore });
    else if (ChatEntry.is(entry)) {
      const { said, sentAt, author } = entry.data;
      const message = { role: 'user' as const, content: `${author.name}: ${said}`, timestamp: sentAt };
      nodes.push({ type: 'message', id, timestamp: new Date(sentAt).toISOString(), message });
    } else
      (entry.model ?? []).forEach((message, i) => {
        if (message.role === 'system') return;
        const from = message.role === 'user' ? inputAuthor(entry) : undefined;
        nodes.push({
          type: 'message',
          id: `${id}.${i}`,
          timestamp,
          message: message.role === 'user' ? { ...message, content: words(message.content, entry) } : message,
          ...(from && from.kind !== 'person' && { from }),
        });
      });
  }
  return nodes;
}

/** An open conversation: what a person can do in it. */
export type Chat = {
  submit(
    text: string,
    id: string,
    known?: Known,
    whenBusy?: 'steer' | 'followUp',
    /** Goes first, as it is: an `@` in it names nothing. */
    commandOutput?: string,
  ): Promise<void>;
  /** The whole conversation, with the pictures tools read, straight from Roam. */
  whole(): Promise<Outline[]>;
  /** A tool result with its pictures, which Roam sends apart. */
  pictured(message: ToolResult): Promise<ToolResult>;
  /** Takes the caller's own queued messages back out of the queue and returns their text. */
  dequeue(): Promise<string>;
  /** Stops the agent. Answers the text of the caller's queued messages, which Roam then takes out of the queue. */
  abort(): Promise<string>;
  /** Settles once the summary is made. `instructions` says what it should keep. */
  compact(instructions?: string): Promise<void>;
  /** What the caller said in the loaded conversation, oldest first. */
  said(): string[];
  close(): void;
};

/** How much of a long conversation is loaded when it opens. The newest compaction ends it sooner, as in Pi. */
const LOADED = 600;

/** Opens a conversation. `update` hears all of it, now and at every change, without gaps. */
export async function openChat(
  { host, ctx, person }: Client,
  { session, conversation }: Target,
  update: (now: Conversation) => void,
  fail: (e: unknown) => void,
): Promise<Chat> {
  const feed = await host.get(AgentConversation, { session, conversation }, ctx);
  const transcript = new ConversationTranscript(
    async (query, limit, context) => {
      if (!feed.entries) throw new Error('Cannot read conversation history');
      const order = query.order ?? 'descending';
      const page = await feed.entries(
        {
          ...(query.minEntryId !== undefined && { minEntry: query.minEntryId }),
          ...(query.maxEntryId !== undefined && { maxEntry: query.maxEntryId }),
          order,
          limit,
        },
        context,
      );
      // Roam sends pages oldest first. Durable expects query order.
      const entries = page.items as EntryRecord[];
      return {
        items: order === 'descending' ? entries.toReversed() : entries,
        ...(page.more && { next: {} }),
      };
    },
    { pageSize: 100 },
  );

  function isMine(entry: Parameters<typeof inputAuthor>[0]) {
    const author = inputAuthor(entry);
    return author?.kind === 'person' && author.person === person;
  }

  let closed = false;
  let current: TranscriptView | undefined;

  /** The newest value Roam sent, while the messages before it are still being fetched. */
  let latest: unknown;
  let filling = false;
  const entries = () => (current?.items ?? []).flatMap((row) => (row.kind === 'entry' ? [row.entry] : []));
  async function render(value: unknown) {
    if (closed) return;
    if (value == null) {
      current = undefined;
      update({ said: [], live: {}, queued: { steer: [], followUp: [] }, canSend: false, canStop: false });
      return;
    }
    current = transcript.merge(value as ConversationView);
    latest = value;
    if (filling) return;
    filling = true;
    try {
      // After a lost connection messages may be missing. They are told in their order, so the rest waits.
      for (let gap; (gap = current?.items.findLast((row) => row.kind === 'gap'));) {
        await transcript.fillGap(gap, ctx);
        current = transcript.merge(latest as ConversationView);
      }
    } finally {
      filling = false;
    }
    if (closed) return;
    const { live, inbox, usage } = docsOf(current);
    update({
      said: outline(entries()),
      live,
      queued: queued(inbox),
      ...(usage && { usage: used(usage) }),
      canSend: !!feed.submit,
      canStop: !!feed.abort,
    });
  }
  async function withBytes(message: ToolResult): Promise<ToolResult> {
    if (!feed.image || !message.content.some(imageRef)) return message;
    const content = [];
    for (const part of message.content) {
      const ref = imageRef(part);
      if (!ref || part.type !== 'image') content.push(part);
      else {
        const data = Buffer.from(await feed.image(ref, ctx)).toString('base64');
        content.push({ type: 'image' as const, mimeType: part.mimeType, data });
      }
    }
    return { ...message, content };
  }

  try {
    if (!feed.view) throw new Error('Cannot read this conversation');
    const watch = await feed.view.watch(ctx);
    // Null for someone who may not read it.
    if (watch.value) current = transcript.merge(watch.value as unknown as ConversationView);
    for (let had = -1; current && feed.entries && entries().length !== had;) {
      had = entries().length;
      if (had >= LOADED || entries().some(({ kind }) => kind === 'pi.compaction')) break;
      await transcript.loadEarlier(ctx);
      current = transcript.merge(watch.value as unknown as ConversationView);
    }
    await render(watch.value);
    watch.start(async (call) => {
      if (closed) return;
      if (call.kind === 'failed') {
        await render(null);
        fail(call.error);
      } else {
        try {
          await render(call.value);
        } catch (e) {
          fail(e);
        }
      }
    });
    void watch.closed.then((end) => {
      if (!closed) fail('error' in end ? end.error : new Error('Conversation disconnected'));
    });
    /** Messages a Stop pulled out of the queue wait in Roam until a composer takes them. */
    async function takeStopped(taken: Map<number, string>) {
      if (!feed.returned || !feed.take) return;
      const returned = await feed.returned.watch(ctx);
      try {
        for (const row of returned.value ?? [])
          if ((await feed.take({ item: row.item }, ctx)) && !taken.has(row.item))
            taken.set(row.item, row.said);
      } finally {
        await returned.stop();
      }
    }
    /** The text of the messages `take` takes out of Roam. Those are nowhere else, so a failure after one keeps it. */
    async function textTaken(take: (taken: Map<number, string>) => Promise<void>) {
      const taken = new Map<number, string>();
      try {
        await take(taken);
      } catch (error) {
        if (!taken.size) throw error;
      }
      return [...taken.values()].join('\n\n');
    }
    return {
      async submit(text, requestId, known = { skills: [] }, whenBusy = 'steer', commandOutput = '') {
        if (!feed.submit) throw new Error('Cannot send messages');
        const said = await parts(text, known);
        if (commandOutput) said.unshift(commandOutput + '\n\n');
        await feed.submit({ parts: said, whenBusy, requestId }, ctx);
      },
      async whole() {
        if (!feed.entries) throw new Error('Cannot read conversation history');
        const all: EntryRecord[] = [];
        for (let more = true; more;) {
          const last = all.at(-1);
          const page = await feed.entries(
            { ...(last && { minEntry: last.id + 1 }), order: 'ascending', limit: 100 } as never,
            ctx,
          );
          all.push(...(page.items as EntryRecord[]));
          more = page.more && page.items.length > 0;
        }
        const nodes = outline(all);
        for (const node of nodes)
          if (node.type === 'message' && node.message.role === 'toolResult')
            node.message = await withBytes(node.message).catch(() => node.message);
        return nodes;
      },
      pictured: (message) => withBytes(message).catch(() => message),
      async dequeue() {
        if (!feed.withdraw) throw new Error('Cannot edit queued messages');
        return textTaken(async (taken) => {
          // Roam refuses to withdraw another person's message, so ask only for our own.
          for (const mode of ['steer', 'followUp'] as const)
            for (const item of docsOf(current).inbox) {
              if (item.mode !== mode || !isMine(item.entry)) continue;
              const id = Number(item.id);
              if ((await feed.withdraw!({ item: id }, ctx)) === 'withdrawn')
                taken.set(id, words(item.content, item.entry));
            }
          await takeStopped(taken);
        });
      },
      async abort() {
        if (!feed.abort) throw new Error('Cannot stop this run');
        const { live } = docsOf(current);
        if (!live.run && live.compactions?.length && feed.cancelCompaction)
          for (const { taskId } of live.compactions)
            await feed.cancelCompaction({ task: Number(taskId) }, ctx);
        else await feed.abort(ctx);
        return textTaken(takeStopped);
      },
      said() {
        return (current?.items ?? []).flatMap((row) => {
          if (row.kind !== 'entry') return [];
          const { entry } = row;
          if (ChatEntry.is(entry)) return entry.data.author.person === person ? [entry.data.said] : [];
          if (!isMine(entry)) return [];
          return (entry.model ?? []).flatMap((m) => (m.role === 'user' ? [words(m.content, entry)] : []));
        });
      },
      async compact(instructions) {
        if (!feed.compact) throw new Error('Cannot compact this conversation');
        await feed.compact(instructions ? { instructions } : {}, ctx);
      },
      close() {
        if (closed) return;
        closed = true;
        void watch.stop();
        feed.release();
      },
    };
  } catch (error) {
    feed.release();
    throw error;
  }
}
