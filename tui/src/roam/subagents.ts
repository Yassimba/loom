import type { ConversationKey } from '@earendil-works/pi-roam/v1/harness';
import type { SubagentRow } from '@earendil-works/pi-roam/v1/sessions';
import type { SessionId } from '@earendil-works/pi-roam/v1';
import type { Client, Subagent, View } from '../types.ts';
import { type Chat, openChat } from './conversation.ts';
import { agentOf } from './things.ts';

/**
 * Follows the subagents of a session. `update` gets them all, in the order they started, at every change. Each one that
 * runs has its conversation open here, for its task and what it used; Roam's list of them says neither.
 */
export function followSubagents(
  c: Client,
  session: SessionId,
  update: (subagents: Subagent[]) => void,
  fail: (error: unknown) => void,
) {
  const known = new Map<ConversationKey, Subagent>();
  const chats = new Map<ConversationKey, Promise<Chat | undefined>>();
  const closing = Promise.withResolvers<void>();
  let closed = false;
  const changed = () => {
    if (!closed) update([...known.values()].sort((a, b) => a.startedAt - b.startedAt));
  };

  function read(conversation: ConversationKey, view: View) {
    const subagent = known.get(conversation);
    if (!subagent) return;
    const task = view.items.findLast((item) => item.kind === 'user' && item.from?.kind === 'conversation');
    subagent.task = task?.text ?? subagent.task;
    subagent.usage = view.usage?.total;
    changed();
  }

  function rows(rows: SubagentRow[]) {
    const now = Date.now();
    const listed = new Set(rows.map((row) => row.conversation));
    for (const { conversation, name, run, lastActivityAt } of rows) {
      const before = known.get(conversation);
      if (run.kind === 'busy') {
        const startedAt = run.work?.startedAt ?? before?.startedAt ?? now;
        known.set(conversation, {
          ...(before ?? { task: '' }),
          conversation,
          name,
          state: 'running',
          startedAt,
          endedAt: undefined,
          rounds: run.work?.rounds ?? 0,
          step: run.work?.step,
        });
        if (!chats.has(conversation))
          chats.set(
            conversation,
            openChat(
              c,
              { session, conversation },
              (view) => read(conversation, view),
              () => {},
            ).catch(() => undefined),
          );
      } else {
        // Roam also lists one as idle between making it and its first run, which is no end to show.
        const ended = before?.state === 'running' ? now : before?.endedAt;
        known.set(conversation, {
          ...(before ?? { task: '', rounds: 0, startedAt: lastActivityAt }),
          conversation,
          name,
          state: run.kind === 'idle' ? 'answered' : run.kind,
          reason: run.kind === 'failed' ? (run.detail ?? run.reason) : undefined,
          step: undefined,
          endedAt: ended,
        });
      }
    }
    // One started for a single answer is archived as soon as it gave it.
    for (const [conversation, subagent] of known)
      if (!listed.has(conversation) && subagent.state === 'running')
        known.set(conversation, { ...subagent, state: 'answered', step: undefined, endedAt: now });
    for (const [conversation, chat] of chats)
      if (known.get(conversation)?.state !== 'running') {
        chats.delete(conversation);
        void chat.then((open) => open?.close());
      }
    changed();
  }

  const following = agentOf(c, session, async (ref) => {
    const watch = await ref.subagents.watch(c.ctx);
    rows(watch.value.rows as SubagentRow[]);
    watch.start(async (call) => {
      if (closed) return;
      if (call.kind === 'failed') fail(call.error);
      else rows(call.value.rows as SubagentRow[]);
    });
    await closing.promise;
    await watch.stop();
  });
  following.catch((error) => {
    if (!closed) fail(error);
  });
  return {
    async stop(conversation: ConversationKey) {
      const chat = await chats.get(conversation);
      if (!chat) throw Error('This subagent is not running.');
      await chat.abort();
    },
    close() {
      closed = true;
      closing.resolve();
      for (const chat of chats.values()) void chat.then((open) => open?.close());
    },
  };
}
