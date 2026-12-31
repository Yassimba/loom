import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld, useThings } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type SeenImage, SeenImages } from "./contract.ts";
import type { Chat } from "./src/work.ts";

export type AgentImage = SeenImage & {
  readonly key: string;
  readonly conversation: ConversationKey;
  /** The subagent that looked at it. None for the agent of the chat. */
  readonly agent?: string | undefined;
};

/**
 * The images that the agent of `chat` looked at, newest first. In the main chat, also those of all subagents.
 */
export function useImages(session: SessionId, chat: ConversationKey) {
  const agents = useThings(session, { kind: AgentKind });
  const thing = agents.kind === "ready" ? agents.rows.at(-1)?.thing : undefined;
  const agent = useHeld(AgentKind.contract, thing && { workspace: session, thing }, ["conversations", "main"]);
  const seen = useHeld(SeenImages, { session }, []);
  const service = seen.kind === "ready" ? seen.held : undefined;
  const read = service?.can.read;
  const { overlap } = useAction(service);
  const [found, setFound] = useState<ReadonlyMap<string, AgentImage>>(new Map());
  const [work, setWork] = useState<Chat>({ steps: [], messages: [] });
  const looked = useRef(new Map<ConversationKey, { readonly state: string; readonly last: number }>());

  const conversations = agent.kind === "ready" ? agent.held.data.conversations.rows : undefined;
  const main = agent.kind === "ready" ? agent.held.data.main : null;
  useEffect(() => {
    if (!read || !conversations || main === null) return;
    // The main agent goes first: a forked subagent repeats its images.
    const ordered = conversations
      .filter(({ conversation }) => chat === main || conversation === chat)
      .toSorted((a, b) => Number(b.conversation === main) - Number(a.conversation === main));
    for (const { conversation, name, lastActivityAt, run } of ordered) {
      const before = looked.current.get(conversation);
      const state = `${lastActivityAt} ${JSON.stringify(run)}`;
      if (before?.state === state) continue;
      looked.current.set(conversation, { state, last: before?.last ?? 0 });
      const isOwn = conversation === chat;
      void overlap((ctx) => read.find({ conversation, after: before?.last ?? 0 }, ctx)).then((result) => {
        const now = looked.current.get(conversation);
        if (result.kind === "failed") {
          // Looks again at the next change.
          if (now?.state === state) looked.current.set(conversation, { ...now, state: "" });
          return;
        }
        const { images, last, steps, messages } = result.value;
        if (now) looked.current.set(conversation, { ...now, last: Math.max(now.last, last) });
        if (isOwn && steps.length + messages.length > 0) setWork((all) => ({ steps: [...all.steps, ...steps], messages: [...all.messages, ...messages] }));
        if (images.length === 0) return;
        setFound((all) => {
          const next = new Map(all);
          for (const image of images) {
            const key = Object.values(image.place).join("-");
            if (isOwn || !next.has(key)) next.set(key, { ...image, key, conversation, agent: isOwn ? undefined : name });
          }
          return next;
        });
      });
    }
  }, [read, conversations, main, chat, overlap]);

  const load = useCallback(
    async ({ conversation, place }: AgentImage) => {
      const result = read && (await overlap((ctx) => read.load({ conversation, place }, ctx)));
      return result?.kind === "done" ? result.value : undefined;
    },
    [read, overlap],
  );
  const images = useMemo(() => [...found.values()].sort((a, b) => b.at - a.at || b.place.entry - a.place.entry || b.place.part - a.place.part), [found]);
  return { images, work, load };
}
