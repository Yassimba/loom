import type { Context } from "@earendil-works/pi-roam/v1";
import {
  type ConversationId,
  defineDocFamily,
  type Harness,
  type HookApi,
  type ToolExecutionResult,
  type ToolHookCall,
} from "@earendil-works/pi-roam/v1/worker";
import { imageStrip } from "./plugin.ts";
import { hashOf, type KeptImage } from "./src/find.ts";

/** Of one script. Each image stays in the session's store. */
const IMAGES_MAX = 50;

const SHARED = { version: 1, scope: "conversation", history: "latest", fork: "initial", family: true, checkpointWhen: () => true } as const;
/** What each script looked at, by the script's call. */
const Looked = defineDocFamily<{ images: KeptImage[] }, null>({ ...SHARED, kind: imageStrip.id("looked"), initial: () => ({ images: [] }) });
/** Each image, by its `KeptImage.key`. Apart, so that a list comes without bytes. */
const Bytes = defineDocFamily<{ data: string }, string>({ ...SHARED, kind: imageStrip.id("bytes"), initial: (data) => ({ data }) });

/** Roam drops what a call in a script gave once the script ends. So this keeps its images. */
export async function keepImages(
  durable: Harness,
  { id, parent, arguments: { path } }: ToolHookCall,
  { output }: ToolExecutionResult,
  api: HookApi,
  ctx: Context,
) {
  const images = Array.isArray(output) ? output.filter((part) => part.type === "image") : [];
  if (!parent || images.length === 0) return;
  const chat = await durable.conversation(api.conversationId, ctx);
  await chat?.commit(async (tx) => {
    const looked = await tx.doc(Looked, api.conversationId, parent.callId, null);
    for (const [nth, { data, mimeType }] of images.entries()) {
      const key = `${id} ${nth}`;
      // Roam can run a call again after a restart.
      if (looked.images.length >= IMAGES_MAX || looked.images.some((each) => each.key === key)) continue;
      await tx.doc(Bytes, api.conversationId, key, data);
      looked.images.push({ key, hash: hashOf(data), mimeType, at: api.now(), ...(typeof path === "string" && { path }) });
    }
  }, ctx);
}

export const keptBy = async (durable: Harness, conversation: ConversationId, script: string, ctx: Context) =>
  (await durable.snapshot(Looked, conversation, script, ctx))?.images ?? [];

export const keptBytes = async (durable: Harness, conversation: ConversationId, key: string, ctx: Context) =>
  (await durable.snapshot(Bytes, conversation, key, ctx))?.data;
