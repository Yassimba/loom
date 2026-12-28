import { parts } from './skills.ts';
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
import { AgentConversation, ChatEntry } from '@earendil-works/pi-roam/v1/sessions';
import type { Chat, Client, Item, Outline, Target, Usage, View } from '../types.ts';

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

/** Where the newest call with this ID that has no result yet is, or -1. */
function openCall(items: Item[], id: string) {
  return items.findLastIndex(({ tool }) => tool && tool.id === id && !tool.result);
}

/** A compaction's summary without the words Durable wraps it in for the model. */
function summary(entry: EntryRecord) {
  const [message] = entry.model ?? [];
  const text = message?.role === 'user' ? words(message.content) : '';
  return text.match(/<summary>\n?([\s\S]*?)\n?<\/summary>/)?.[1] ?? text;
}

function committed(items: Item[], entry: EntryRecord) {
  const start = items.length;
  rows(items, entry);
  for (let i = start; i < items.length; i++) items[i].id = `${entry.id}:${i - start}`;
}

function rows(items: Item[], entry: EntryRecord) {
  if (ChatEntry.is(entry)) {
    items.push({ kind: 'user', title: entry.data.author.name, text: entry.data.said });
    return;
  }
  if (entry.kind === 'pi.compaction') {
    items.push({ kind: 'compaction', text: summary(entry) });
    return;
  }
  if (entry.kind === 'pi.reset') {
    items.push({ kind: 'tool', title: 'Context', text: 'Reset' });
    return;
  }
  for (const message of entry.model ?? []) {
    switch (message.role) {
      case 'user':
        items.push({ kind: 'user', text: words(message.content, entry) });
        break;
      case 'assistant':
        assistant(items, message);
        break;
      case 'toolResult': {
        const call = items[openCall(items, message.toolCallId)]?.tool;
        if (call) call.result = message;
        // The call itself is in history that is not loaded yet.
        else
          items.push({
            kind: 'tool',
            title: message.toolName,
            text: words(message.content),
            tool: { id: message.toolCallId, args: {}, result: message },
          });
      }
    }
  }
}

function activity(items: Item[], docs: TranscriptView['docs']) {
  const live: LiveState = docs['pi.live'] ?? {};
  const inbox = docs['pi.inbox'] as InboxState | undefined;
  assistant(items, live.generation?.message, true);
  if (live.generation?.retry) items.push({ kind: 'error', text: 'Retrying: ' + live.generation.retry.error });
  for (const slot of [...(live.tools ?? []), ...(live.nestedTools ?? [])]) {
    if (slot.status === 'done') continue;
    const at = openCall(items, slot.callId);
    // Saved rows are shared between updates, so progress goes on a copy.
    if (at >= 0) items[at] = { ...items[at], tool: { ...items[at].tool!, live: slot } };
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
  const queued = (inbox?.items ?? []).flatMap((item) =>
    item.mode === 'write' ? [] : [{ mode: item.mode, text: words(item.content, item.entry) }],
  );
  return {
    busy: Boolean(live.run || live.compactions?.length),
    compacting: Boolean(live.compactions?.length),
    // The agent takes steering messages first.
    queued: [...queued.filter((q) => q.mode === 'steer'), ...queued.filter((q) => q.mode === 'followUp')],
  };
}

/** The newest reply's usage, unless the context was compacted or reset after it: then its size is unknown. */
function contextUsage(entry: EntryRecord, before: Usage | undefined): Usage | undefined {
  if (entry.kind === 'pi.compaction' || entry.kind === 'pi.reset') return undefined;
  const reply = entry.model?.findLast((message) => message.role === 'assistant');
  return reply?.usage ?? before;
}

/** Everything in the conversation's `pi.usage` ledger: its replies, its tools and Roam's own requests for it. */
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

export async function openChat(
  { host, ctx, person }: Client,
  { session, conversation }: Target,
  update: (view: View) => void,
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

  let closed = false;
  let current: TranscriptView | undefined;
  let history: Item[] = [];
  let last: Usage | undefined;
  let usage: View['usage'];
  let ledger: unknown;
  function render(value: unknown) {
    if (closed) return;
    if (value == null) {
      current = undefined;
      update({ items: [], busy: false, canSend: false, canStop: false });
      return;
    }
    const next = transcript.merge(value as ConversationView);
    if (next.items !== current?.items) {
      history = [];
      const before = last;
      last = undefined;
      for (const row of next.items) {
        const before = last;
        if (row.kind === 'entry') last = contextUsage(row.entry, last);
        if (row.kind === 'entry') committed(history, row.entry);
        // What the context held when it was compacted: the reply before it says.
        const made = history.at(-1);
        if (row.kind === 'entry' && row.entry.kind === 'pi.compaction' && made)
          made.tokens = before?.totalTokens;
        if (row.kind === 'gap')
          history.push({
            kind: 'tool',
            title: 'History',
            text: 'Some messages are missing. Load earlier history to see them.',
          });
      }
      if (last !== before) usage = undefined;
    }
    current = next;
    // Summed again only when Roam's ledger or the newest reply changed, so the footer can tell by identity.
    if (!usage || next.docs['pi.usage'] !== ledger) {
      ledger = next.docs['pi.usage'];
      usage = { total: spent(ledger as UsageState | undefined), ...(last && { last }) };
    }
    const items = history.slice();
    update({ items, ...activity(items, next.docs), canSend: !!feed.submit, canStop: !!feed.abort, usage });
  }

  try {
    if (!feed.view) throw new Error('Cannot read this conversation');
    const watch = await feed.view.watch(ctx);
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
    return {
      async submit(text, requestId, skills = [], whenBusy = 'steer') {
        if (!feed.submit) throw new Error('Cannot send messages');
        await feed.submit({ parts: parts(text, skills), whenBusy, requestId }, ctx);
      },
      outline() {
        const nodes: Outline[] = [];
        for (const row of current?.items ?? []) {
          if (row.kind !== 'entry') continue;
          const { entry } = row;
          const first = entry.model?.[0];
          const timestamp = new Date((first && 'timestamp' in first && first.timestamp) || 0).toISOString();
          if (entry.kind === 'pi.compaction') {
            const tokensBefore = history.find((item) => item.id === `${entry.id}:0`)?.tokens ?? 0;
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
              // People typed only the words: the sender block and mention payloads are for the model.
              const shown =
                message.role === 'user' ? { ...message, content: words(message.content, entry) } : message;
              nodes.push({ type: 'message', id: `${entry.id}.${i}`, timestamp, message: shown });
            });
        }
        return nodes;
      },
      async dequeue() {
        if (!feed.withdraw || !feed.take || !feed.returned) throw new Error('Cannot edit queued messages');
        const queued = (current?.docs['pi.inbox'] as InboxState | undefined)?.items ?? [];
        const taken = new Map<number, string>();
        // Roam refuses to withdraw another person's message, so ask only for our own.
        for (const mode of ['steer', 'followUp'] as const)
          for (const item of queued) {
            if (item.mode !== mode) continue;
            const author = inputAuthor(item.entry);
            if (author?.kind !== 'person' || author.person !== person) continue;
            const id = Number(item.id);
            if ((await feed.withdraw({ item: id }, ctx)) === 'withdrawn')
              taken.set(id, words(item.content, item.entry));
          }
        // Messages a Stop already pulled out of the queue wait here until a composer takes them.
        const returned = await feed.returned.watch(ctx);
        try {
          for (const row of returned.value ?? [])
            if ((await feed.take({ item: row.item }, ctx)) && !taken.has(row.item))
              taken.set(row.item, row.said);
        } finally {
          await returned.stop();
        }
        return [...taken.values()].join('\n\n');
      },
      async abort() {
        if (!feed.abort) throw new Error('Cannot stop this run');
        await feed.abort(ctx);
      },
      async compact() {
        if (!feed.compact) throw new Error('Cannot compact this conversation');
        await feed.compact({}, ctx);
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
