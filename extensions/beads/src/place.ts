import type { Status } from "../../whiteboard/asking.ts";
import type { Bead, BeadProject, Group } from "../contract.ts";

/** Where a bead stands on the page: its group in br, and what its chats do now. `chats` holds chats without a bead. */
export type Section = Group | "stalled" | "chats";
export type LiveChat = {
  readonly session: string;
  readonly status: Status;
  readonly name: string;
  /** The workspace that holds the chat. Empty when it is not known. */
  readonly parent: string;
};
type Live = ReadonlyMap<string, LiveChat>;

/** Pi can't see a Claude or Codex in a terminal, so a bead is stalled only after a day of silence. */
const SILENT_MS = 24 * 60 * 60_000;
const isBusy = (status: Status) => status === "working" || status === "needs-you";
const asksYou = (status: Status | undefined) => status === "needs-you" || status === "failed";

export function sectionOf({ group, sessions, updatedAt }: Bead, live: Live, now: number): Section {
  if (group === "done") return group;
  const does = sessions.map((session) => live.get(session)?.status);
  if (does.some(asksYou)) return "you";
  if (group !== "working" || does.includes("working")) return group;
  return now - Date.parse(updatedAt) < SILENT_MS ? group : "stalled";
}

export function looseChats(live: Live, beads: readonly Bead[], projects: readonly BeadProject[]): (LiveChat & { readonly project: BeadProject })[] {
  const open = new Set(beads.flatMap(({ group, sessions }) => (group === "done" ? [] : sessions)));
  const onAny = new Set(beads.flatMap(({ sessions }) => sessions));
  return [...live.values()].flatMap((chat) => {
    const project = projects.find(({ hasBeads, workspaces }) => hasBeads && workspaces.some((it) => it === chat.parent));
    const isTaken = open.has(chat.session) || (onAny.has(chat.session) && !isBusy(chat.status));
    return project && !isTaken ? [{ ...chat, project }] : [];
  });
}

const URGENT: readonly Status[] = ["needs-you", "failed", "working", "new-answer"];
export const mostUrgent = (chats: readonly LiveChat[]): LiveChat | undefined => URGENT.flatMap((status) => chats.filter((chat) => chat.status === status))[0];

export const looseSection = ({ status }: LiveChat): Section => (asksYou(status) ? "you" : "chats");

export const needsYou = (beads: readonly Bead[], live: Live, projects: readonly BeadProject[], now: number): number =>
  beads.filter((bead) => sectionOf(bead, live, now) === "you").length + looseChats(live, beads, projects).filter((it) => looseSection(it) === "you").length;

export function closest<B extends Pick<Bead, "title">>(name: string, beads: readonly B[]): B[] {
  const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu));
  const wanted = wordsOf(name);
  const score = new Map(beads.map((bead) => [bead, [...wordsOf(bead.title)].filter((word) => wanted.has(word)).length]));
  return beads.toSorted((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0));
}
