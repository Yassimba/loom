import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { pluginFile } from "@earendil-works/chord/plugins";
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ByMeaning, type FindByMeaning } from "../session-search/contract.server.ts";
import { chatsIn, FORMAT, type Found } from "../session-search/src/search.ts";
import { sessionMeaning as plugin } from "./plugin.ts";

/** How long a search waits. Without an answer it goes by words alone. */
const PATIENCE = 2_000;

type Answer = { readonly ready: true } | { readonly id: number; readonly found: readonly Found[] } | { readonly id: number; readonly error: string };

export default defineFacet((host) => {
  contribute(host, plugin.id("reader"), (self) => {
    const runtime = self.registry(ServerRuntime);
    let ask: FindByMeaning = async () => [];
    self.contribute(ByMeaning, (question) => ask(question));
    self.onLive(async (ctx) => {
      const { cacheDir, dataDir } = runtime.value;
      const folder = join(cacheDir, plugin.name);
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const thread = new Worker(pluginFile("thread.mjs"), {
        workerData: { folder, chats: chatsIn(dataDir), format: FORMAT, saved: join(folder, "vectors.sqlite") },
      });
      const waiting = new Map<number, (answer: Answer) => void>();
      let asked = 0;
      thread.on("message", (answer: Answer) => {
        if ("id" in answer) return waiting.get(answer.id)?.(answer);
        ask = (question) =>
          new Promise((resolve, reject) => {
            const id = asked++;
            const done = () => {
              clearTimeout(timer);
              waiting.delete(id);
            };
            const timer = setTimeout(() => {
              done();
              reject(new Error("session-meaning: the model took too long"));
            }, PATIENCE);
            waiting.set(id, (given) => {
              done();
              if ("found" in given) resolve(given.found);
              else reject(new Error("error" in given ? given.error : "no answer"));
            });
            thread.postMessage({ id, question });
          });
      });
      try {
        // An error here has Pi Roam start this again after a while: the download may have failed for want of a network.
        await new Promise<void>((stop, fail) => {
          ctx.abortSignal?.addEventListener("abort", () => stop(), { once: true });
          thread.on("error", fail);
          thread.on("exit", () => fail(new Error("session-meaning: the thread ended by itself")));
        });
      } finally {
        ask = async () => [];
        await thread.terminate();
      }
    });
  });
});
