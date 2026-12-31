import { int, obj, oneOf, opt, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { citePlugin } from "./plugin.ts";

export const TEXT_MAX = 8_000;
export const COMMENT_MAX = 4_000;
export const AROUND_MAX = 80;
/** Pi Roam gives the agent only the first 20 mentions of a message. A later citation would lose its comment. */
export const MENTIONS_READ = 20;

const Entry = int({ min: 1, max: Number.MAX_SAFE_INTEGER });
const Offset = int({ min: 0, max: Number.MAX_SAFE_INTEGER });

export const CitationSubject = obj({
  session: SessionId,
  conversation: ConversationKey,
  from: oneOf("answer", "message", "other"),
  entry: opt(Entry),
  through: opt(Entry),
  start: Offset,
  end: Offset,
  before: str({ max: AROUND_MAX }),
  text: str({ min: 1, max: TEXT_MAX }),
  after: str({ max: AROUND_MAX }),
  comment: str({ max: COMMENT_MAX }),
});

export type CitationSubject = Static<typeof CitationSubject>;

export const CitationMention = defineMentionType(citePlugin.id("passage"), CitationSubject);

export function oneLine(text: string, max: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  const letters = [...line];
  return letters.length <= max ? line : `${letters.slice(0, max).join("").trimEnd()}…`;
}

export const citationLabel = ({ text }: Pick<CitationSubject, "text">): string => `“${oneLine(text, 60)}”`;
