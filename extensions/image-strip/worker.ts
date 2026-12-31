import { type Context, contribute, defineFacet, invalid, until } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess, defineExtension, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { SeenImages } from "./contract.ts";
import { keepImages, keptBy, keptBytes } from "./kept.ts";
import { imageStrip } from "./plugin.ts";
import { findImages } from "./src/find.ts";

/** Small, because each entry comes with the bytes of its images. */
const PAGE = 50;

export default defineFacet((host) => {
  contribute(host, imageStrip.id("keep"), (self) => {
    const harness = self.registry(SessionHarness);
    const keep = hook(ToolTask, {
      afterTool: async (call, result, api, ctx) => {
        const open = harness.value;
        if (open) await keepImages(open.durable, call, result, api, ctx);
        return undefined;
      },
    });
    self.contribute(HarnessPlugins, [defineExtension({ name: imageStrip.id("keep"), hooks: [keep] })]);
  });

  host.serve(
    SeenImages,
    (_params, _principal, _admitted, self) => {
      const harness = self.registry(SessionHarness);
      const open = async (key: ConversationKey, ctx: Context) => {
        const durable = (await until(harness, (each) => each !== undefined, ctx))?.durable;
        const chat = await durable?.conversation(conversationId(key), ctx);
        if (!durable || !chat) throw invalid("args", `image-strip: this session has no conversation ${key}`);
        return { durable, chat };
      };
      return {
        find: async ({ conversation, after }, ctx) => {
          const { durable, chat } = await open(conversation, ctx);
          return findImages<NonNullable<Parameters<typeof chat.entries>[2]>>(
            (cursor) => chat.entries({ order: "descending" }, PAGE, cursor, ctx),
            // A fork shows the entries of the conversation it came from.
            (entry, script) => keptBy(durable, entry.conversationId, script, ctx),
            after,
          );
        },
        load: async ({ conversation, place }, ctx) => {
          const { durable, chat } = await open(conversation, ctx);
          const { items } = await chat.entries({ minEntryId: place.entry, maxEntryId: place.entry }, 1, undefined, ctx);
          const [entry] = items;
          const message = entry?.model?.[place.message];
          const part = message?.role === "toolResult" ? message.content[place.part] : undefined;
          const own = part?.type === "image" ? part.data : undefined;
          const data = entry && place.kept !== undefined ? await keptBytes(durable, entry.conversationId, place.kept, ctx) : own;
          if (data === undefined) throw invalid("args", "image-strip: no image there");
          return Uint8Array.from(Buffer.from(data, "base64"));
        },
      };
    },
    { admit: admitBySessionAccess(SeenImages) },
  );
});
