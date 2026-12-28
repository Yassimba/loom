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
import type { Client, Item, Outline, Target, ToolResult, Usage, View } from '../types.ts';

function words(content: UserInput, entry?: Pick<EntryRecord, 'kind' | 'data'>) {
  if (typeof content === 'string') return content;
  const parts = inputAuthor(entry) ? saidParts(content, entry) : content;
  return parts.map((part) => (part.type === 'text' ? part.text : '[image]')).join('\n');
}

function assistant(
  items: Item[],
  message: Extract<NonNullable<EntryRecord['model']>[number], { role: 'assistant' }> | undefined,
  streaming = false,
) {
  if (!message) return;
  for (const part of message.content) {
    switch (part.type) {
      case 'text':
        if (part.text) items.push({ kind: 'assistant', text: part.text, streaming });
        break;
      case 'thinking':
        if (!part.redacted && part.thinking) items.push({ kind: 'thinking', text: part.thinking });
        break;
      case 'toolCall':
        items.push({
          kind: 'tool',
          title: part.name,
          text: JSON.stringify(part.arguments),
          tool: { id: part.id, args: part.arguments },
        });
    }
  }
  if (message.errorMessage) items.push({ kind: 'error', text: message.errorMessage });
}

/** A tool result with its images' bytes, once they are here. */
type Pictured = (message: ToolResult, key: string) => ToolResult;
const imageRef = (part: object) => ('ref' in part ? (part.ref as ImageRef) : undefined);

function openCall(items: Item[], id: string) {
  return items.findLast((item) => item.tool?.id === id && !item.tool.result)?.tool;
}

/** A compaction's summary without the words Durable wraps it in for the model. */
function summary(entry: EntryRecord) {
  const [message] = entry.model ?? [];
  const text = message?.role === 'user' ? words(message.content) : '';
  return text.match(/<summary>\n?([\s\S]*?)\n?<\/summary>/)?.[1] ?? text;
}

function committed(items: Item[], entry: EntryRecord, pictured: Pictured) {
  const start = items.length;
  rows(items, entry, pictured);
  for (let i = start; i < items.length; i++) items[i].id = `${entry.id}:${i - start}`;
}

function rows(items: Item[], entry: EntryRecord, pictured: Pictured) {
  if (ChatEntry.is(entry)) {
    items.push({ kind: 'user', title: entry.data.author.name, text: entry.data.said });
    return;
  }
  if (entry.kind === 'pi.compaction') {
    items.push({ kind: 'compaction', text: summary(entry) });
    return;
  }
  if (entry.kind === 'pi.reset') {
    items.push({ kind: 'note', title: 'Context', text: 'Reset' });
    return;
  }
  for (const [i, message] of (entry.model ?? []).entries()) {
    switch (message.role) {
      case 'user': {
        const from = inputAuthor(entry);
        items.push({
          kind: 'user',
          text: words(message.content, entry),
          ...(from && from.kind !== 'person' && { from }),
        });
        break;
      }
      case 'assistant':
        assistant(items, message);
        break;
      case 'toolResult': {
        const result = pictured(message, `${entry.id}.${i}`);
        const call = openCall(items, message.toolCallId);
        if (call) call.result = result;
        else
          items.push({
            kind: 'tool',
            title: message.toolName,
            text: words(message.content),
            tool: { id: message.toolCallId, args: {}, result },
          });
      }
    }
  }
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

function activity(items: Item[], { live, inbox }: ReturnType<typeof docsOf>) {
  assistant(items, live.generation?.message, true);
  if (live.generation?.retry) items.push({ kind: 'error', text: 'Retrying: ' + live.generation.retry.error });
  for (const slot of [...(live.tools ?? []), ...(live.nestedTools ?? [])]) {
    if (slot.status === 'done') continue;
    const call = openCall(items, slot.callId);
    if (call) call.live = slot;
    else {
      const args = 'arguments' in slot ? slot.arguments : {};
      items.push({
        kind: 'tool',
        title: slot.name,
        text: JSON.stringify(args),
        tool: { id: slot.callId, args, live: slot },
      });
    }
  }
  if (live.compactionFailure) items.push({ kind: 'error', text: live.compactionFailure.error });
  if (live.runFailure) {
    const text = live.runFailure.detail || live.runFailure.reason;
    if (items.at(-1)?.text !== text) items.push({ kind: 'error', text });
  }
  const queued = inbox.flatMap((item) =>
    item.mode === 'write' ? [] : [{ mode: item.mode, text: words(item.content, item.entry) }],
  );
  return {
    busy: Boolean(live.run || live.compactions?.length),
    // One in the background, while the agent goes on working, needs no word.
    compacting: live.compactions?.find((c) => c.blocking || c.trigger === 'manual' || !live.run)?.trigger,
    // The agent takes steering messages first.
    queued: [...queued.filter((q) => q.mode === 'steer'), ...queued.filter((q) => q.mode === 'followUp')],
  };
}

function contextUsage(entry: EntryRecord, before: Usage | undefined): Usage | undefined {
  if (entry.kind === 'pi.compaction' || entry.kind === 'pi.reset') return undefined;
  // A reply cut short reports no size of its own.
  const reply = entry.model?.findLast(
    (m) => m.role === 'assistant' && m.stopReason !== 'aborted' && m.stopReason !== 'error',
  );
  return reply?.role === 'assistant' ? (reply.usage ?? before) : before;
}

function spent(ledger: UsageState | undefined): Usage {
  const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { total: 0 } };
  for (const usage of [...Object.values(ledger?.models ?? {}), ...Object.values(ledger?.tools ?? {})]) {
    total.input += usage.input;
    total.output += usage.output;
    total.cacheRead += usage.cacheRead;
    total.cacheWrite += usage.cacheWrite;
    total.totalTokens += usage.totalTokens;
    total.cost.total += usage.cost.total;
  }
  return total;
}

/** Entries in the shape of Pi's own session entries. */
function outline(entries: EntryRecord[]): Outline[] {
  const nodes: Outline[] = [];
  let last: Usage | undefined;
  for (const entry of entries) {
    const first = entry.model?.[0];
    const timestamp = new Date((first && 'timestamp' in first && first.timestamp) || 0).toISOString();
    const tokensBefore = last?.totalTokens ?? 0;
    last = contextUsage(entry, last);
    if (entry.kind === 'pi.compaction') {
      nodes.push({
        type: 'compaction',
        id: String(entry.id),
        timestamp,
        summary: summary(entry),
        tokensBefore,
      });
    } else if (ChatEntry.is(entry))
      nodes.push({
        type: 'message',
        id: String(entry.id),
        timestamp: new Date(entry.data.sentAt).toISOString(),
        message: { role: 'user', content: entry.data.said, timestamp: entry.data.sentAt },
      });
    else
      (entry.model ?? []).forEach((message, i) => {
        if (message.role === 'system') return;
        const shown =
          message.role === 'user' ? { ...message, content: words(message.content, entry) } : message;
        nodes.push({ type: 'message', id: `${entry.id}.${i}`, timestamp, message: shown });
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
  /** The loaded conversation as Pi's session tree reads one: its messages in order, oldest first. */
  outline(): Outline[];
  /** The whole conversation, with the pictures tools read, straight from Roam. */
  whole(): Promise<Outline[]>;
  /** What the conversation has used. */
  usage(): Usage;
  /** Draws again, for a setting that says more or less of what is loaded. */
  redraw(): void;
  /** Takes the caller's own queued messages back out of the queue and returns their text. */
  dequeue(): Promise<string>;
  /** Stops the agent. Answers the text of the caller's queued messages, which Roam then takes out of the queue. */
  abort(): Promise<string>;
  /** Settles once the summary is made. `instructions` says what it should keep. */
  compact(instructions?: string): Promise<void>;
  /** What the caller said in the loaded conversation, oldest first. */
  said(): string[];
  earlier(): Promise<void>;
  close(): void;
};

export async function openChat(
  { host, ctx, person }: Client,
  { session, conversation }: Target,
  update: (view: View) => void,
  fail: (e: unknown) => void,
  images: () => boolean = () => false,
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

  // Roam sends where an image is, not its bytes. They are fetched one at a time, newest first.
  const drawn = new Map<string, ToolResult>();
  const asked = new Set<string>();
  const waiting: { key: string; message: ToolResult }[] = [];
  let fetching = false;
  let redraw = () => {};
  function pictured(message: ToolResult, key: string) {
    if (!images() || !feed.image || !message.content.some(imageRef)) return message;
    if (!asked.has(key)) {
      asked.add(key);
      waiting.push({ key, message });
      void fetchImages();
    }
    return drawn.get(key) ?? message;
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
  async function fetchImages() {
    if (fetching) return;
    fetching = true;
    await null; // after the frame that asked
    for (let next = waiting.pop(); next && !closed; next = waiting.pop()) {
      try {
        drawn.set(next.key, await withBytes(next.message));
        redraw();
      } catch {
        // The picture stays a word. The conversation is still readable.
      }
    }
    fetching = false;
  }
  function render(value: unknown) {
    if (closed) return;
    if (value == null) {
      current = undefined;
      update({ items: [], busy: false, canSend: false, canStop: false });
      return;
    }
    current = transcript.merge(value as ConversationView);
    const items: Item[] = [];
    let last: Usage | undefined;
    for (const row of current.items) {
      if (row.kind === 'gap')
        items.push({
          kind: 'note',
          title: 'History',
          text: 'Some messages are missing. /earlier loads them.',
        });
      if (row.kind !== 'entry') continue;
      const tokensBeforeCompaction = last?.totalTokens;
      last = contextUsage(row.entry, last);
      committed(items, row.entry, pictured);
      const made = items.at(-1);
      if (made?.kind === 'compaction') made.tokens = tokensBeforeCompaction;
    }
    const docs = docsOf(current);
    const usage = { total: spent(docs.usage), ...(last && { last }) };
    update({ items, ...activity(items, docs), canSend: !!feed.submit, canStop: !!feed.abort, usage });
  }

  try {
    if (!feed.view) throw new Error('Cannot read this conversation');
    const watch = await feed.view.watch(ctx);
    redraw = () => current && render(watch.value);
    render(watch.value);
    watch.start(async (call) => {
      if (closed) return;
      if (call.kind === 'failed') {
        render(null);
        fail(call.error);
      } else {
        try {
          render(call.value);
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
      outline: () =>
        outline((current?.items ?? []).flatMap((row) => (row.kind === 'entry' ? [row.entry] : []))),
      async whole() {
        if (!feed.entries) throw new Error('Cannot read conversation history');
        const entries: EntryRecord[] = [];
        for (let more = true; more;) {
          const last = entries.at(-1);
          const page = await feed.entries(
            { ...(last && { minEntry: last.id + 1 }), order: 'ascending', limit: 100 } as never,
            ctx,
          );
          entries.push(...(page.items as EntryRecord[]));
          more = page.more && page.items.length > 0;
        }
        const nodes = outline(entries);
        for (const node of nodes)
          if (node.type === 'message' && node.message.role === 'toolResult')
            node.message = await withBytes(node.message).catch(() => node.message);
        return nodes;
      },
      usage: () => spent(docsOf(current).usage),
      redraw: () => redraw(),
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
      async earlier() {
        if (!current || closed) return;
        const gap = current.items.findLast((row) => row.kind === 'gap');
        if (gap) await transcript.fillGap(gap, ctx);
        else await transcript.loadEarlier(ctx);
        if (current) render(watch.value);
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
