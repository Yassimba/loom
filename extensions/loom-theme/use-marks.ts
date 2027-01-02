import type { PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld, useThings } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { type ChatMark, ChatMarks, type MarksOfChat } from "./marks.ts";

/** An agent can add several entries a second. */
const READ_MS = 500;
const CHATS_MAX = 30;
/** So that a chat you come back to has its marks at once. */
const kept = new Map<string, MarksOfChat>();

function keep(name: string, marks: MarksOfChat) {
  kept.delete(name);
  kept.set(name, marks);
  if (kept.size > CHATS_MAX) kept.delete(kept.keys().next().value ?? "");
}

/** The marks of all of the chat, also of what the page has not loaded. `newest` is the last row on the page: Pi doesn't count what people say to each other as activity. */
export function useMarks(session: SessionId, conversation: ConversationKey, newest: string): MarksOfChat | undefined {
  const name = `${session} ${conversation}`;
  const agents = useThings(session, { kind: AgentKind });
  const thing = agents.kind === "ready" ? agents.rows.at(-1)?.thing : undefined;
  const agent = useHeld(AgentKind.contract, thing && { workspace: session, thing }, ["conversations"]);
  const params = useMemo(() => ({ session }), [session]);
  const hold = useHeld(ChatMarks, params, []);
  const read = hold.kind === "ready" ? hold.held.can.read : undefined;
  const { overlap } = useAction(hold.kind === "ready" ? hold.held : undefined);
  const [marks, setMarks] = useState(() => kept.get(name));
  const info = agent.kind === "ready" ? agent.held.data.conversations.rows.find((it) => it.conversation === conversation) : undefined;
  const state = info && `${info.lastActivityAt} ${JSON.stringify(info.run)}`;
  const readAt = useRef(0);
  // `state` and `newest` say that the chat has something new.
  useEffect(() => {
    if (!read) return;
    const ask = () => {
      readAt.current = performance.now();
      void overlap((ctx) => read.find({ conversation }, ctx)).then((result) => {
        if (result.kind === "failed") return;
        keep(name, result.value);
        setMarks(result.value);
      });
    };
    const wait = readAt.current === 0 ? 0 : readAt.current + READ_MS - performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Without a timer if it can: a page that draws a long chat runs its timers late.
    if (wait > 0) timer = setTimeout(ask, wait);
    else ask();
    // An answer that is on its way still counts, or a busy agent would keep the marks away.
    return () => clearTimeout(timer);
  }, [read, overlap, conversation, name, state, newest]);
  return marks;
}

/** `tag`: you tag someone. `tagged`: someone tags you. `day`: a new day, or a pause of over an hour. */
export type Kind = Exclude<ChatMark["kind"], "message"> | "you" | "tag" | "tagged" | "day";
export type Shown = Omit<ChatMark, "kind"> & { readonly kind: Kind; readonly key: string };

const HOUR = 3_600_000;
const dayOf = (time: number) => new Date(time).toDateString();

/** What `me` sees of the marks, from top to bottom. */
export function shownTo(marks: readonly ChatMark[], me: PersonId | undefined): readonly Shown[] {
  return marks
    .flatMap((mark): Shown[] => {
      const { kind, entry, said } = mark;
      const shown = (as: Kind, place = mark.place): Shown => ({ ...mark, kind: as, place, key: `${as} ${entry} ${mark.url ?? ""}` });
      if (kind !== "message") return [shown(kind)];
      if (!said) return [];
      const { by, tags, at, since } = said;
      const later = since !== undefined && (at - since > HOUR || dayOf(at) !== dayOf(since)) ? [shown("day", Math.max(0, mark.place - 1))] : [];
      if (by === me) return [...later, shown(tags.length > 0 ? "tag" : "you")];
      // Only people: agents often write someone's name without wanting them.
      return me !== undefined && tags.includes(me) ? [...later, shown("tagged")] : later;
    })
    .sort((a, b) => a.place - b.place);
}
