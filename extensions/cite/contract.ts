import { arr, int, obj, oneOf, opt, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { citePlugin } from "./plugin.ts";

export const TEXT_MAX = 8_000;
export const COMMENT_MAX = 4_000;
export const AROUND_MAX = 80;
/** Pi Roam gives the agent only the first 20 mentions of a message. A later citation would lose its comment. */
export const MENTIONS_READ = 20;
export const PATH_MAX = 12;
export const ID_MAX = 1_000;

const Entry = int({ min: 1, max: Number.MAX_SAFE_INTEGER });
const Offset = int({ min: 0, max: Number.MAX_SAFE_INTEGER });

export const CitationSubject = obj({
  session: SessionId,
  conversation: ConversationKey,
  from: oneOf("answer", "message", "other"),
  /** What it is about, when that is no selected text. `text` then holds the first words of it. */
  thing: opt(oneOf("answer", "card", "picture", "diagram")),
  /** Leads to one part of it, from big to small: a table, a row, a cell. `id` is what a diagram's source calls it. */
  path: opt(arr(obj({ id: opt(str({ min: 1, max: ID_MAX + 1 })), name: str({ min: 1, max: 300 }) }), { min: 1, max: PATH_MAX })),
  /** Which one it is, when its entry shows several. */
  nth: opt(int({ min: 1, max: 1_000 })),
  entry: opt(Entry),
  /** The tool call that a picture under Steps came from. */
  call: opt(str({ min: 1, max: 4_000 })),
  through: opt(Entry),
  start: Offset,
  end: Offset,
  before: str({ max: AROUND_MAX }),
  text: str({ max: TEXT_MAX }),
  after: str({ max: AROUND_MAX }),
  comment: str({ max: COMMENT_MAX }),
});

export type CitationSubject = Static<typeof CitationSubject>;
export type Thing = NonNullable<CitationSubject["thing"]>;

export const CitationMention = defineMentionType(citePlugin.id("passage"), CitationSubject);

export function oneLine(text: string, max: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  const letters = [...line];
  return letters.length <= max ? line : `${letters.slice(0, max).join("").trimEnd()}…`;
}

const NAMES: Record<Thing, string> = { answer: "Answer", card: "Card", picture: "Picture", diagram: "Diagram" };

type Cited = Pick<CitationSubject, "thing" | "path" | "nth" | "text">;

/** Names what is cited. `names`: the words for a whole thing, in the reader's language. */
export function citationLabel({ thing, path, nth, text }: Cited, max = 60, names = NAMES): string {
  const part = path?.at(-1);
  if (thing !== undefined && part !== undefined) return `${wholeLabel({ thing, nth }, names)} › ${oneLine(part.name, max)}`;
  const quoted = text === "" ? [] : [`“${oneLine(text, max)}”`];
  return (thing === undefined ? quoted : [wholeLabel({ thing, nth }, names), ...quoted]).join(" ");
}

/** The whole thing and the parts that lead to the one that is cited. */
export const citationSteps = ({ thing, path, nth }: Cited, names = NAMES): readonly string[] | undefined =>
  thing === undefined || path === undefined ? undefined : [wholeLabel({ thing, nth }, names), ...path.map(({ name }) => name)];

export const citationInFull = (cited: Cited, names = NAMES): string => citationSteps(cited, names)?.join(" › ") ?? citationLabel(cited, 300, names);

const wholeLabel = ({ thing, nth }: { readonly thing: Thing; readonly nth?: number | undefined }, names: Record<Thing, string>): string =>
  [names[thing], ...(nth === undefined ? [] : [String(nth)])].join(" ");
