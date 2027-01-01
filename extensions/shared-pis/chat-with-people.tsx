import { Composer } from "@earendil-works/elanor-react";
import { PartyMention, type PartySubject } from "@earendil-works/pi-roam/v1/mentions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef } from "react";

type Chip = { id: string; label: string; type?: string; subject?: unknown };

const isPerson = (part: string | Chip | undefined) =>
  typeof part === "object" && part.type === PartyMention.name && (part.subject as PartySubject).kind === "person";

/** Turns on chat mode when a message starts with a mention of a person, and off again when that mention is removed. */
export function ChatWithPeople(_: ComposerButtonProps) {
  const mark = useRef<HTMLSpanElement>(null);
  const people = Composer.useValue<Chip, "first" | "later" | "none" | "empty">((value) => {
    if (value.length === 0) return "empty";
    if (isPerson(value.find((part) => typeof part !== "string" || part.trim() !== ""))) return "first";
    return value.some(isPerson) ? "later" : "none";
  });
  const before = useRef(people);
  const turnedOn = useRef(false);
  const deleting = useRef(false);

  // Sending also empties the field, but then chat mode stays on.
  useEffect(() => {
    const composer = mark.current?.closest("[data-composer]");
    if (!composer) return;
    const stop = new AbortController();
    const look = (event: Event) => {
      deleting.current = isDeleting(event);
    };
    for (const type of ["keydown", "beforeinput", "cut", "pointerdown"]) composer.addEventListener(type, look, { capture: true, signal: stop.signal });
    return () => stop.abort();
  }, []);

  useEffect(() => {
    // Pi has no other way for a plugin to switch it.
    const press = (mode: "on" | "off") => {
      const button = mark.current?.closest("[data-composer]")?.querySelector<HTMLButtonElement>(`[data-composer-chat-mode="${mode}"]`);
      button?.click();
      return button !== undefined && button !== null;
    };
    if (people === "first" && before.current !== "first") turnedOn.current = press("off") || turnedOn.current;
    if (people === "none" || people === "empty") {
      if (turnedOn.current && (people === "none" || deleting.current)) press("on");
      turnedOn.current = false;
    }
    before.current = people;
  }, [people]);
  return <span hidden ref={mark} />;
}

function isDeleting(event: Event) {
  if (event instanceof KeyboardEvent)
    return event.key === "Backspace" || event.key === "Delete" || ((event.metaKey || event.ctrlKey) && /^[xz]$/i.test(event.key));
  return event.type === "cut" || (event instanceof InputEvent && /^(delete|history)/.test(event.inputType));
}
