import { createHash } from "node:crypto";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { Found, SeenImage, Step } from "../contract.ts";

/** Reads entries from the newest to the oldest. */
export type ReadPage<Cursor> = (cursor: Cursor | undefined) => Promise<{ readonly items: readonly EntryRecord[]; readonly next?: Cursor }>;

export const hashOf = (data: string) => createHash("sha256").update(data).digest("base64");

/** An image that a script looked at. */
export type KeptImage = { key: string; hash: string; mimeType: string; at: number; path?: string };

/** What the script with this call looked at. */
export type ReadKept = (entry: EntryRecord, script: string) => Promise<readonly KeptImage[]>;

/** The rest of a very long chat shows no images. */
const IMAGES_MAX = 200;
const PAGES_MAX = 40;

export async function findImages<Cursor>(read: ReadPage<Cursor>, kept: ReadKept, after: number): Promise<Found> {
  const found: (Omit<SeenImage, "step" | "name"> & { readonly path?: string | undefined })[] = [];
  const calls = new Map<string, { readonly entry: number; readonly path: string }>();
  const steps: Step[] = [];
  const messages: number[] = [];
  let last = after;
  let cursor: Cursor | undefined;
  for (let page = 0; page < PAGES_MAX; page++) {
    const { items, next } = await read(cursor);
    for (const entry of items) {
      for (const [call, path] of pathsOf(entry)) calls.set(call, { entry: entry.id, path });
      if (entry.id <= after) continue;
      last = Math.max(last, entry.id);
      found.push(...(await imagesOf(entry, kept)));
      steps.push(...stepsOf(entry));
      if (entry.model?.some(({ role }) => role === "user")) messages.push(entry.id);
    }
    const reachedOld = items.some(({ id }) => id <= after);
    // The call of an image can be older than `after`.
    const allNamed = found.every(({ call }) => calls.has(call));
    if (next === undefined || found.length >= IMAGES_MAX || (reachedOld && (allNamed || page > 0))) break;
    cursor = next;
  }
  const images = found.map(({ path: own, ...image }): SeenImage => {
    const { entry: step = image.place.entry, path: called = "" } = calls.get(image.call) ?? {};
    const path = own ?? called;
    return path ? { ...image, step, name: path.split(/[\\/]/).at(-1) ?? path } : { ...image, step };
  });
  return { images, steps, messages, last };
}

async function imagesOf(entry: EntryRecord, kept: ReadKept) {
  const each = (entry.model ?? []).map(async (message, at) => {
    if (message.role !== "toolResult") return [];
    const { toolCallId: call } = message;
    const looked = message.toolName === "codemode" ? await kept(entry, call) : [];
    const hashes = new Set(looked.map(({ hash }) => hash));
    const own = message.content.flatMap((part, nth) =>
      // A script can also give the agent an image that it looked at.
      part.type === "image" && !(hashes.size > 0 && hashes.has(hashOf(part.data)))
        ? [{ place: { entry: entry.id, message: at, part: nth }, mimeType: part.mimeType, at: message.timestamp as EpochMs, call }]
        : [],
    );
    const inside = looked.map(({ key, mimeType, at: time, path }, nth) => ({
      place: { entry: entry.id, message: at, part: nth, kept: key },
      mimeType,
      at: time as EpochMs,
      call,
      path,
    }));
    return [...own, ...inside];
  });
  return (await Promise.all(each)).flat();
}

/** The calls by their ids, and the thinking as `t:<time>`. */
function stepsOf(entry: EntryRecord): Step[] {
  return (entry.model ?? []).flatMap((message) => {
    if (message.role !== "assistant") return [];
    const at = message.timestamp as EpochMs;
    const calls = message.content.flatMap((part) => (part.type === "toolCall" ? [part.id] : []));
    return [`t:${at}`, ...calls].map((id) => ({ id, entry: entry.id, at }));
  });
}

/** An empty path for a call without one, such as a screenshot from an MCP server. */
function pathsOf(entry: EntryRecord): [call: string, path: string][] {
  return (entry.model ?? []).flatMap((message) => {
    if (message.role !== "assistant") return [];
    return message.content.flatMap((part): [string, string][] => {
      if (part.type !== "toolCall") return [];
      const { path } = part.arguments as { path?: unknown };
      return [[part.id, typeof path === "string" ? path : ""]];
    });
  });
}
