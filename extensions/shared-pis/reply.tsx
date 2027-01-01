import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { ChatBubbleIcon, createPortal, Popover, useHeld, useMe, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { Composer, type ComposerButtonProps, type ComposerProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./reply.module.css";
import { quoteOf } from "./reply-quote.ts";

const NOTHING = [] as const;
/** Only sent messages of people, and finished answers: a queued message has no entry yet. */
const MESSAGE = `[data-scroll-anchor^="entry:"] :is([data-transcript-user="own"], [data-transcript-user="person"], [data-transcript-answer="final"])`;

/** Puts a Reply button at every message. It sits in the message box, which knows the chat and only shows to people who may write. */
export function Replies({ where: { session, conversation } }: ComposerButtonProps) {
  if (session === undefined || conversation === undefined) return null;
  return <RepliesIn conversation={conversation} key={conversation} session={session} />;
}

type Chat = { readonly session: SessionId; readonly conversation: ConversationKey };

function RepliesIn({ session, conversation }: Chat) {
  // People talk to each other only in the main conversation, not in a subagent's.
  const main = useMainConversation(session);
  const [transcript, setTranscript] = useState<Element>();
  const places = useButtonPlaces(main.kind === "ready" && main.main === conversation ? transcript : undefined);
  if (transcript === undefined) return <Found conversation={conversation} found={setTranscript} />;
  return [...places].map(([message, { key, place }]) =>
    createPortal(<ReplyButton conversation={conversation} message={message} session={session} />, place, key),
  );
}

/** Goes once it found the transcript, because any element here gives the row a height. */
function Found({ conversation, found }: { readonly conversation: ConversationKey; readonly found: (transcript: Element) => void }) {
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    for (let around = mark.current?.parentElement; around; around = around.parentElement) {
      const transcript = around.querySelector(`[data-transcript="${conversation}"]`);
      if (transcript) return found(transcript);
    }
  });
  return <span hidden ref={mark} />;
}

type Places = ReadonlyMap<Element, { readonly key: string; readonly place: HTMLElement }>;
let made = 0;

/** Pi has no slot for a button at a person's message, so this adds an element to every message that is on the page. */
function useButtonPlaces(transcript: Element | undefined): Places {
  const [places, setPlaces] = useState<Places>(new Map());
  useEffect(() => {
    if (transcript === undefined) return;
    let now: Places = new Map();
    let frame = 0;
    const look = () => {
      const next = new Map<Element, { key: string; place: HTMLElement }>();
      for (const message of transcript.querySelectorAll(MESSAGE)) {
        const known = now.get(message);
        // Next to the message of a person, in the place that Elanor's grid keeps for actions.
        const inside = message.matches("[data-transcript-user]") ? message : message.querySelector("[data-transcript-answer-foot]")?.firstElementChild;
        if (!inside) continue;
        const place = known?.place ?? document.createElement("span");
        place.style.gridArea = "actions";
        if (place.parentElement !== inside) inside.append(place);
        next.set(message, known ?? { key: `reply-${++made}`, place });
      }
      if (next.size === now.size && [...next.keys()].every((message) => now.has(message))) return;
      now = next;
      setPlaces(next);
    };
    const changes = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(look);
    });
    look();
    changes.observe(transcript, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      for (const { place } of now.values()) place.remove();
      setPlaces(new Map());
    };
  }, [transcript]);
  return places;
}

function ReplyButton({ session, conversation, message }: Chat & { readonly message: Element }) {
  const { t } = useMessages(messages);
  const me = useMe();
  const popup = usePopup();
  const button = useRef<HTMLButtonElement>(null);
  const [quote, setQuote] = useState("");
  const user = message.getAttribute("data-transcript-user");
  const open = () => {
    const own = me?.kind === "person" ? me.name : undefined;
    const author = user === null ? "Pi" : user === "own" ? own : senderOf(message);
    setQuote(quoteOf(author || t("someone"), textOf(message) || t("noText")));
    popup.onOpenChange(true);
  };
  return (
    <span className={user === null ? undefined : styles.beside} data-own={user === "own" ? "" : undefined}>
      <Tooltip.Root>
        <Tooltip.Trigger
          render={
            <IconButton aria-expanded={popup.open} aria-haspopup="dialog" aria-label={t("reply")} data-reply="" onClick={open} ref={button}>
              <ChatBubbleIcon />
            </IconButton>
          }
        />
        <Tooltip.Portal>
          <Tooltip.Positioner>
            <Tooltip.Popup>{t("reply")}</Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      </Tooltip.Root>
      <Popover.Root popup={popup}>
        <Popover.Portal>
          <Popover.Positioner
            align={user === "own" ? "end" : "start"}
            // An answer has no box of its own, so the text of the reply lines up with the text of the answer.
            alignOffset={user === null ? -TEXT_INSET : 0}
            anchor={{ getBoundingClientRect: () => placeOf(message, button.current) }}
            side="bottom"
          >
            <Popover.Popup aria-label={t("reply")} className={styles.panel} data-reply-panel="">
              <blockquote className={styles.quote}>{quote.slice(2).trim()}</blockquote>
              <ReplyBox conversation={conversation} onSent={() => popup.onOpenChange(false)} quote={quote} session={session} />
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </span>
  );
}

/** From the panel's edge to its words, as in `reply.module.css`. */
const TEXT_INSET = 18;

/** Where the panel lines up with the message. It opens below a bubble that is all in view, else below the button. */
function placeOf(message: Element, button: Element | null): DOMRect {
  const bubble = message.querySelector('[class*="message-module_bubble"]')?.getBoundingClientRect();
  if (bubble && bubble.top >= 0 && bubble.bottom <= window.innerHeight) return bubble;
  const { left, width } = bubble ?? (message.querySelector("[data-transcript-markdown]") ?? message).getBoundingClientRect();
  const { top, height } = (button ?? message).getBoundingClientRect();
  return new DOMRect(left, top, width, height);
}

function senderOf(message: Element): string | undefined {
  const id = message.getAttribute("aria-labelledby");
  return (id && document.getElementById(id)?.textContent) || undefined;
}

/** Without what the message itself quotes, so that a reply to a reply shows only the last one. */
function textOf(message: Element): string {
  // Unlike textContent, it keeps the words of two paragraphs apart.
  // biome-ignore lint/performance/useDomNodeTextContent: see above.
  if (message.matches("[data-transcript-answer]")) return message.querySelector<HTMLElement>("[data-transcript-markdown]")?.innerText ?? "";
  return [...message.querySelectorAll("p")].flatMap((words) => (words.closest("blockquote") ? [] : [words.textContent])).join(" ");
}

const SLOTS: ComposerProps["slots"] = ["suggestions"];

function ReplyBox({ session, conversation, quote, onSent }: Chat & { readonly quote: string; readonly onSent: () => void }) {
  const { t } = useMessages(messages);
  const feed = useHeld(AgentConversation, { session, conversation }, NOTHING);
  const sender = feed.kind === "ready" ? feed.held.can.send : undefined;
  const [where] = useState<MentionWhere>({ workspace: session, session, conversation });
  if (sender === undefined) return null;
  return (
    <Composer
      draft={`${session}/${conversation}/reply/${quote}`}
      placeholder={t("replyHint")}
      send={async (parts, _how, ctx) => {
        await sender.submit({ parts: [quote, ...parts], whenBusy: "steer", to: "people", requestId: uuidv7() }, ctx);
        onSent();
      }}
      slots={SLOTS}
      where={where}
    />
  );
}
