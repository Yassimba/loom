import { Composer, type ComposerValue } from "@earendil-works/elanor-react";
import { PartyMention, type PartySubject } from "@earendil-works/pi-roam/v1/mentions";
import { usePeople } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { type Finished, finishedName } from "./typed.ts";

type Chip = { id: string; label: string; kind: "mention"; type: string; subject: PartySubject };
type Party = { name: string; subject: PartySubject };

/** Pi's own name for the session's agent. */
const AGENT = "pi";

/** Turns a typed `@anna` or `@Pi` into a mention. Pi does that itself only for the exact capitals. */
export function TypedMentions({ where: { workspace, session } }: ComposerButtonProps) {
  const mark = useRef<HTMLSpanElement>(null);
  const undone = useRef(new Set<string>());
  const { getValue, insert } = Composer.useActions<Chip>();
  const list = usePeople(session ?? workspace);
  const rows = list.kind === "ready" ? list.rows : undefined;
  const parties = useMemo(
    () =>
      (rows ?? []).flatMap(({ party, name }): Party[] => {
        if (party.kind === "person") return [{ name, subject: party }];
        return party.kind === "agent" && party.session === session ? [{ name: AGENT, subject: party }] : [];
      }),
    [rows, session],
  );
  const find = useCallback((value: ComposerValue<Chip>) => findIn(value, parties, undone.current), [parties]);
  const found = Composer.useValue<Chip, string | undefined>((value) => {
    if (value.length === 0) undone.current.clear();
    return find(value)?.key;
  });
  useEffect(() => {
    if (!found) return;
    // Pi replaces an exact name right after this effect, so look again once it did.
    const timer = setTimeout(() => {
      const value = getValue();
      const name = find(value);
      if (!name) return;
      undone.current.add(name.key);
      const chip: Chip = { kind: "mention", id: crypto.randomUUID(), label: name.who.name, type: PartyMention.name, subject: name.who.subject };
      // The caret ends up behind what is inserted, so that has to reach to where the caret is.
      const toEnd = isAtEnd(mark.current);
      const rest = toEnd ? [name.text.slice(name.nameEnd), ...value.slice(name.part + 1)] : [name.text.slice(name.nameEnd, name.typedEnd)];
      const end = toEnd ? value.reduce((sum, part) => sum + lengthOf(part), 0) : name.offset + name.typedEnd;
      insert([chip, ...rest], { at: { start: name.offset + name.start, end } });
    });
    return () => clearTimeout(timer);
  }, [found, find, getValue, insert]);
  return <span hidden ref={mark} />;
}

type Place = Finished<Party> & { key: string; part: number; text: string; offset: number };

/** `undone` has the names that were a mention before: whoever pressed Undo wants the text. */
function findIn(value: ComposerValue<Chip>, parties: readonly Party[], undone: ReadonlySet<string>): Place | undefined {
  let offset = 0;
  for (const [part, text] of value.entries()) {
    const name = typeof text === "string" ? finishedName(text, parties) : undefined;
    const key = name && `${offset + name.start}:${name.who.name}`;
    if (typeof text === "string" && name && key && !undone.has(key)) return { ...name, key, part, text, offset };
    offset += lengthOf(text);
  }
  return undefined;
}

/** The composer counts a chip as one character. */
const lengthOf = (part: string | Chip) => (typeof part === "string" ? part.length : 1);

function isAtEnd(mark: Element | null) {
  const field = mark?.closest("[data-composer]")?.querySelector("[contenteditable]");
  const caret = document.getSelection();
  if (!field || !caret?.focusNode || !field.contains(caret.focusNode)) return true;
  const after = document.createRange();
  after.setStart(caret.focusNode, caret.focusOffset);
  after.setEnd(field, field.childNodes.length);
  return after.toString().trim() === "";
}
