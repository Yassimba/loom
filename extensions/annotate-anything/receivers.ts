import type { SessionId } from "@earendil-works/pi-roam/v1";
import { type MentionPart, PartyMention, type PartySubject } from "@earendil-works/pi-roam/v1/mentions";

export type Mention = MentionPart;

/** What a comment is made of. A pasted text is a part of its own until it is sent. */
type Parts = readonly (string | { readonly label?: string; readonly kind: string; readonly text?: string })[];

const isMention = (part: Parts[number]): part is Mention => typeof part !== "string" && part.kind === "mention";

const partyIn = (part: Parts[number]): PartySubject | undefined =>
  isMention(part) && part.type === PartyMention.name ? (part.subject as PartySubject) : undefined;

/** Who gets the comment, when it tags a person. Pi answers too when it is tagged as well. Empty: it goes to Pi only. */
export function receivers(parts: Parts, session: SessionId): readonly string[] {
  const names = new Set<string>();
  let isPiTagged = false;
  for (const part of parts) {
    const party = partyIn(part);
    if (party?.kind === "person") names.add((part as Mention).label);
    else if (party?.kind === "agent" && party.session === session) isPiTagged = true;
  }
  return names.size === 0 ? [] : [...names, ...(isPiTagged ? ["Pi"] : [])];
}

export const mentionsIn = (parts: Parts): readonly Mention[] => parts.filter(isMention);

export const commentIn = (parts: Parts): string =>
  parts.map((part) => (typeof part === "string" ? part : isMention(part) ? `@${part.label}` : (part.text ?? part.kind))).join("");
