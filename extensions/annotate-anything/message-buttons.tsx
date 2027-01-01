import { createPortal, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import styles from "./annotate.module.css";
import { AnnotateWhole } from "./answer-foot.tsx";
import { messages } from "./messages.ts";

/** Only sent messages: a queued one has no entry yet. */
const MESSAGE = '[data-scroll-anchor^="entry:"] [data-transcript-user="person"]';

type Places = ReadonlyMap<Element, { readonly key: string; readonly place: HTMLElement }>;
let made = 0;

/** Puts an Annotate button at every message of someone else. At your own, a pen would look like it edits the message. */
export function MessageButtons({ transcript }: { readonly transcript: () => Element | undefined }) {
  const { t } = useMessages(messages);
  return [...usePlaces(transcript).values()].map(({ key, place }) =>
    createPortal(
      <span className={styles.beside}>
        <AnnotateWhole label={t("annotateMessage")} />
      </span>,
      place,
      key,
    ),
  );
}

/** Pi has no slot for a button at a person's message, so this adds an element to every message that is on the page. */
function usePlaces(transcript: () => Element | undefined): Places {
  const [places, setPlaces] = useState<Places>(new Map());
  useEffect(() => {
    let now: Places = new Map();
    let drawn: Element | undefined;
    let frame = 0;
    const changes = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(look);
    });
    const look = () => {
      if (drawn === undefined) {
        drawn = transcript();
        changes.disconnect();
        changes.observe(drawn ?? document.body, { childList: true, subtree: true });
      }
      if (drawn === undefined) return;
      const next = new Map<Element, { key: string; place: HTMLElement }>();
      for (const message of drawn.querySelectorAll(MESSAGE)) {
        const known = now.get(message);
        const place = known?.place ?? document.createElement("span");
        // Beside the message, in the place that Elanor's grid keeps for actions.
        place.style.gridArea = "actions";
        if (place.parentElement !== message) message.append(place);
        next.set(message, known ?? { key: `annotate-${++made}`, place });
      }
      if (next.size === now.size && [...next.keys()].every((message) => now.has(message))) return;
      now = next;
      setPlaces(next);
    };
    look();
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      for (const { place } of now.values()) place.remove();
      setPlaces(new Map());
    };
  }, [transcript]);
  return places;
}

/** What the person wrote, without what it quotes: a reply to a reply shows only the last one. */
export function wordsOf(message: Element): Range {
  const range = document.createRange();
  range.selectNodeContents(message.querySelector('[class*="message-module_bubble"]') ?? message);
  const quoted = [...message.querySelectorAll("blockquote")].at(-1);
  if (quoted !== undefined) range.setStartAfter(quoted);
  return range;
}

/** Who wrote the message that `element` is in. Empty: nobody did, or Pi does not show who. */
export function senderOf(element: Element, me: string | undefined): string {
  const message = element.closest("[data-transcript-user]");
  if (message === null) return "";
  if (message.getAttribute("data-transcript-user") === "own") return me ?? "";
  const id = message.getAttribute("aria-labelledby");
  return (id && document.getElementById(id)?.textContent) || "";
}
