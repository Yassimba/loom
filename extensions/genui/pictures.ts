// Keeps the pictures of a card. The agent's own file is often in a temporary folder, or changes later.
import { createHash } from "node:crypto";
import { type Context, lastName } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ExecutionEnv, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import type { Picture } from "./own.ts";

const TYPES: Readonly<Record<string, string>> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
const SIZE_MAX = 20 * 1024 * 1024;
/** So small that every real picture is resized: that is how the image library tells the original size. */
const TINY = { maxWidth: 8, maxHeight: 8, maxBytes: 100_000 };

export type PictureStore = {
  /** The machine the conversation works on, and the folder there for the files of its session. */
  readonly place: (conversation: ConversationKey, env: ExecutionEnv, context: Context) => Promise<{ readonly machine: MachineId; readonly folder: string }>;
  readonly images: () => WorkerRuntime["images"];
};

/** The picture files that a card names, also those in lists. */
export function pathsIn(card: string): string[] {
  const texts = [...card.matchAll(/"(?:\\.|[^"\\])*"/g)].flatMap(([text]) => {
    try {
      return [String(JSON.parse(text))];
    } catch {
      return [];
    }
  });
  return [...new Set(texts.filter((text) => typeOf(text)))];
}

const typeOf = (path: string) => TYPES[/\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? ""];

/** Copies each picture. `why` says for the agent what is wrong with the others. */
export async function keepPictures(
  paths: readonly string[],
  conversation: ConversationKey,
  env: ExecutionEnv,
  { place, images }: PictureStore,
  context: Context,
) {
  const { machine, folder } = await place(conversation, env, context);
  const files: Record<string, Picture> = {};
  const why: Record<string, string> = {};
  for (const path of paths) {
    const info = await env.fileInfo(path, context);
    if (!info.ok) why[path] = "there is no such file";
    else if (info.value.size > SIZE_MAX) why[path] = "it is larger than 20 MB";
    if (why[path]) continue;
    const read = await env.readBinaryFile(path, context);
    if (!read.ok) {
      why[path] = read.error.message;
      continue;
    }
    const small = await images().prepare(read.value, typeOf(path) ?? "", TINY);
    if (!small) {
      why[path] = "it is not a picture that can be read";
      continue;
    }
    const digest = createHash("sha256").update(read.value).digest("hex").slice(0, 16);
    const kept = orThrow(await env.joinPath([folder, `${digest}-${lastName(path)}`], context));
    orThrow(await env.createDir(folder, { recursive: true }, context));
    orThrow(await env.writeFile(kept, read.value, context));
    const { width, height } = small.resized?.from ?? { width: TINY.maxWidth, height: TINY.maxHeight };
    files[path] = { path: kept, width, height };
  }
  return { pictures: { machine, files }, why };
}

function orThrow<T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Error }): T {
  if (result.ok) return result.value;
  throw new Error(`Can't keep the picture: ${result.error.message}`);
}
