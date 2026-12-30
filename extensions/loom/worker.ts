import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import { type Context, contribute, defineFacet, type PersonId, reportError, until } from "@earendil-works/pi-roam/v1";
import { conversationKey, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { type ConversationId, chord, defineExtension, section, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { Mode } from "./adhd/contract.ts";
import { loom } from "./plugin.ts";

// `pluginFile` itself refuses a path outside the plugin.
const RULES = readFileSync(resolve(pluginFile("."), "../../skills/i-have-adhd/SKILL.md"), "utf8")
  .replace(/^---\n[\s\S]*?\n---\n/, "")
  .trim();

export default defineFacet((host) => {
  contribute(host, loom.id("adhd-rules"), (self) => {
    const { session } = self.registry(WorkerRuntime).value;
    const settings = self.registry(SessionSettings);
    const harness = self.registry(SessionHarness);
    let last = false;
    const isOn = (conversation: ConversationId, context: Context) =>
      chord(async (ctx) => {
        const mode = await ctx.get(Mode, { session });
        const chosen = await until(mode.on, () => true, ctx);
        if (chosen !== null) return chosen;
        const starter = await starterOf(harness.value, conversation, ctx);
        return starter ? mode.begin({ starter }, ctx) : false;
      }, context);
    self.contribute(HarnessPlugins, [
      defineExtension({
        name: loom.id("adhd-rules"),
        sections: [
          section("i-have-adhd", async ({ conversationId }, context) => {
            // Subagents write for an agent.
            const now = settings.value;
            if (!now?.known || now.main !== conversationKey(conversationId)) return undefined;
            try {
              last = await isOn(conversationId, context);
            } catch (error) {
              // The chat goes on as it was.
              if (context.abortSignal?.aborted) throw error;
              reportError("adhd: can't read whether ADHD mode is on", error, context);
            }
            return last ? RULES : undefined;
          }),
        ],
      }),
    ]);
  });
});

/** Who wrote first in the chat, if a person did. */
async function starterOf(harness: OpenHarness | undefined, id: ConversationId, context: Context): Promise<PersonId | undefined> {
  const conversation = await harness?.durable.conversation(id, context);
  for (let cursor: Parameters<NonNullable<typeof conversation>["entries"]>[2]; conversation; ) {
    const { items, next } = await conversation.entries({ order: "ascending" }, 100, cursor, context);
    for (const entry of items) {
      const author = inputAuthor(entry);
      if (author?.kind === "person") return author.person;
    }
    if (!next) return undefined;
    cursor = next;
  }
  return undefined;
}
