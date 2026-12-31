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

/** The summary of a compaction, without the text that Durable adds around it for the model. */
function summary(entry: EntryRecord) {
  const [message] = entry.model ?? [];
  const text = message?.role === 'user' ? words(message.content) : '';
  return text.match(/<summary>\n?([\s\S]*?)\n?<\/summary>/)?.[1] ?? text;
}

function docsOf(view: TranscriptView | undefined) {
  const docs = view?.docs ?? {};
  return {
    live: (docs['pi.live'] ?? {}) as LiveState,
    inbox: ((docs['pi.inbox'] as InboxState | undefined)?.items ?? []) as InboxState['items'],
    usage: docs['pi.usage'] as UsageState | undefined,
  };
}

function queued(inbox: InboxState['items']): Conversation['queued'] {
  const of = (mode: 'steer' | 'followUp') =>
    inbox.flatMap((item) => (item.mode === mode ? [words(item.content, item.entry)] : []));
  return { steer: of('steer'), followUp: of('followUp') };
}

function contextUsage(entry: EntryRecord, before: Usage | undefined): Usage | undefined {
  if (entry.kind === 'pi.compaction' || entry.kind === 'pi.reset') return undefined;
  // An interrupted or failed reply does not report its size.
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

export type Chat = {
  submit(
    text: string,
    id: string,
    known?: Known,
    whenBusy?: 'steer' | 'followUp',
    commandOutput?: string,
  ): Promise<void>;
  whole(): Promise<Outline[]>;
  pictured(message: ToolResult): Promise<ToolResult>;
  dequeue(): Promise<string>;
  abort(): Promise<string>;
  compact(instructions?: string): Promise<void>;
  said(): string[];
  close(): void;
};

const LOADED = 600;

export async function openChat(
  { host, ctx, person }: Client,
  { session, conversation }: Target,
  update: (now: Conversation) => void,
  fail: (e: unknown) => void,
): Promise<Chat> {
  const feed = await host.get(AgentConversation, { session, conversation }, ctx);
  const transcript = new ConversationTranscript(
    async (query, limit, context) => {
      if (!feed.entries) throw new Error('You cannot read this conversation.');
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
    if (!feed.view) throw new Error('You cannot read this conversation.');
    const watch = await feed.view.watch(ctx);
    if (watch.value) current = transcript.merge(watch.value as unknown as ConversationView);
    for (let had = -1; current && feed.entries && entries().length !== had;) {
      had = entries().length;
      if (had >= LOADED) break;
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
    /** Takes the queued messages that a stop removed. Roam keeps them until someone takes them. */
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
        if (!feed.submit) throw new Error('You cannot send messages in this session.');
        const said = await parts(text, known);
        if (commandOutput) said.unshift(commandOutput + '\n\n');
        await feed.submit({ parts: said, whenBusy, requestId }, ctx);
      },
      async whole() {
        if (!feed.entries) throw new Error('You cannot read this conversation.');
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
        if (!feed.withdraw) throw new Error('You cannot take back queued messages.');
        return textTaken(async (taken) => {
          // Roam lets you withdraw only your own messages.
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
        if (!feed.abort) throw new Error('You cannot stop this agent.');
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
        if (!feed.compact) throw new Error('You cannot compact this conversation.');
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
