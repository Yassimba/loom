import { contribute, defineFacet, reportError, untilAborted } from "@earendil-works/pi-roam/v1";
import { SessionMention } from "@earendil-works/pi-roam/v1/sessions";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { MentionExpanders, mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { TagFeed } from "./contract.ts";
import { SHARED_SESSION, TaggedSessionMention, withTag } from "./mention.ts";
import { reportRuns } from "./notifications/worker.ts";
import { personTags } from "./plugin.ts";
import { isNewSession, sendUnsentTags, tagsOf } from "./send-tags.ts";

export default defineFacet((host) => {
  reportRuns(host);
  contribute(host, personTags.id("tagged-session"), (self) => {
    const expanders = self.registry(MentionExpanders);
    mentionExpander(self, TaggedSessionMention, {
      ids: ({ session, pi }) => [...(pi ? [["pi", pi] as const] : []), ["session", session]],
      available: () => ({ kind: "readable" }),
      expand: async (subject, at, budget, ctx) => {
        const { session, pi } = subject;
        const type = pi ? SHARED_SESSION : SessionMention.name;
        return withTag(subject, await expanders.value?.get(type)?.value.worker.expand(pi ? { pi, session } : { session }, at, budget, ctx));
      },
    });
  });
  contribute(host, personTags.id("tag-watcher"), (self) => {
    const runtime = self.registry(WorkerRuntime);
    const harness = self.registry(SessionHarness);
    self.onLive(async (ctx) => {
      const feed = runtime.value.host.hold(TagFeed, {}, ctx);
      const isOver = () => ctx.abortSignal?.aborted === true;
      let watching: { detach(): void } | undefined;
      let firstLive: number | undefined;
      let sending = false;
      let sendAgain = false;
      const sendTags = async () => {
        sendAgain = true;
        if (sending) return;
        sending = true;
        try {
          while (sendAgain && !isOver()) {
            sendAgain = false;
            const open = harness.value;
            if (!open || open.closing) continue;
            await open.ready(ctx);
            if (!open.closing)
              await sendUnsentTags(
                open.durable,
                { send: (tags) => feed.tagged(tags, ctx), isNew: isNewSession(runtime.value.session), firstLive: () => firstLive },
                ctx,
              );
          }
        } catch (error) {
          if (!isOver()) reportError("person-tags: can't read new tags", error, ctx);
        } finally {
          sending = false;
        }
      };
      const watch = (open: OpenHarness | undefined) => {
        watching?.detach();
        watching = open?.durable.observeCommits({
          advance: ({ changes }) => {
            for (const change of changes) {
              if (change.type !== "entry" || !tagsOf(change.value)) continue;
              firstLive ??= change.value.id;
              void sendTags();
            }
          },
          end: () => {},
        });
        void sendTags();
      };
      const opened = await harness.watch(ctx);
      const connected = await feed.state.watch(ctx);
      connected.start(async (call) => {
        if (call.kind === "value" && call.value.kind === "live") void sendTags();
      });
      opened.start(async () => watch(harness.value));
      watch(harness.value);
      try {
        await untilAborted(ctx);
      } finally {
        watching?.detach();
        await Promise.all([opened.stop(), connected.stop()]);
        feed.release();
      }
    });
  });
});
