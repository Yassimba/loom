import { BACKGROUND_CONTEXT, type Context, contribute, type FacetHost, type PersonId, type PiRoamPrincipal, reportError } from "@earendil-works/pi-roam/v1";
import { conversationKey, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { defineExtension, type EntryRecord, GenerationTask, hook, type RunEnd, type RunEndApi, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { personTags } from "../plugin.ts";
import { RunFeed } from "./contract.ts";

const TEXT_MAX = 400;

export function reportRuns(host: FacetHost<PiRoamPrincipal>) {
  contribute(host, personTags.id("run-watcher"), (self) => {
    const runtime = self.registry(WorkerRuntime);
    const report = async (end: RunEnd, api: RunEndApi, ctx: Context) => {
      if (end.kind === "unanswered" && end.reason === "nothing_to_answer") return;
      const stopped = end.kind === "unanswered" && (end.reason === "aborted" || end.reason === "reset");
      const ended = {
        conversation: conversationKey(api.conversationId),
        how: end.kind === "answered" ? "done" : stopped ? "stopped" : "failed",
        text: end.kind === "answered" ? plain(wordsOf(await api.entry(end.answer, ctx))) : (end.detail ?? "").slice(0, TEXT_MAX),
        asked: await askedBy(api, ctx),
      } as const;
      const { asked, ...rest } = ended;
      runtime.value.host
        .root(async (root) => (await root.get(RunFeed, {})).ended(asked ? { ...rest, asked } : rest, root), BACKGROUND_CONTEXT)
        .catch((error) => reportError("person-tags: can't report that a run ended", error, BACKGROUND_CONTEXT));
    };
    self.contribute(HarnessPlugins, [
      defineExtension({ name: personTags.id("runs"), hooks: [hook(GenerationTask, { onRunEnd: (end, api, ctx) => report(end, api, ctx) })] }),
    ]);
  });
}

async function askedBy(api: RunEndApi, ctx: Context): Promise<PersonId | undefined> {
  for (let cursor: Parameters<RunEndApi["entries"]>[2]; ; ) {
    const { items, next } = await api.entries({ order: "descending" }, 100, cursor, ctx);
    for (const entry of items) {
      const author = inputAuthor(entry);
      if (author?.kind === "person") return author.person;
      if (author?.kind === "plugin" || author?.kind === "agent") return undefined;
    }
    if (!next) return undefined;
    cursor = next;
  }
}

function wordsOf(entry: EntryRecord | undefined) {
  const message = entry?.model?.[0];
  return message?.role === "assistant" ? message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n") : "";
}

const plain = (text: string) =>
  text
    .slice(0, TEXT_MAX * 2)
    .replace(/^\s*(#+|>|[-*])\s+/gm, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|`/g, "")
    .trim()
    .slice(0, TEXT_MAX)
    .toWellFormed();
