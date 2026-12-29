import {
  BACKGROUND_CONTEXT,
  contribute,
  type FacetHost,
  type PiRoamPrincipal,
  reportError,
  type Watchable,
  withCancel,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { HarnessSettings, type RunSettings, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { loom } from "../../plugin.ts";
import { AutocompactKind, type Budget } from "../../tui/src/roam/autocompact-kind.ts";
import { compactionFor } from "./src/policy.ts";

/** Makes every conversation of the session, subagents included, compact at the budget. */
export function followBudget(host: FacetHost<PiRoamPrincipal>) {
  contribute(host, loom.id("autocompact-worker"), (self) => {
    const settings = self.writable<RunSettings>({});
    self.contribute(HarnessSettings, settings);
    let budget: Budget = null;
    let providers: Parameters<typeof compactionFor>[1] = [];
    const update = () => settings.set({ compaction: compactionFor(budget, providers) });

    thingHarness(self, AutocompactKind, (things) => {
      const tokens = withTicks(things.at(-1)?.ref, "use")?.tokens;
      return follow(tokens ? [tokens] : [], ([now = null]) => {
        budget = now;
        update();
      });
    });
    thingHarness(self, ModelProvider, (things) =>
      follow(
        things.map(({ ref }) => ref.models),
        (lists) => {
          providers = things.map(({ thing }, i) => ({ id: thing, models: lists[i]?.rows ?? [] }));
          update();
        },
      ),
    );
  });
}

/** A part that tells `update` what `members` hold, now and at every change. The agent's first request waits for it. */
function follow<T>(members: readonly Watchable<T>[], update: (values: (T | undefined)[]) => void) {
  const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
  const values: (T | undefined)[] = members.map(() => undefined);
  let started: Promise<unknown> | undefined;
  const start = () => {
    started ??= Promise.all(
      members.map(async (member, i) => {
        const take = (value: T) => {
          if (context.abortSignal?.aborted) return;
          values[i] = value;
          update(values);
        };
        try {
          const watch = await member.watch(context);
          take(watch.value);
          watch.start(async (call) => {
            if (call.kind === "value") take(call.value);
          });
        } catch (error) {
          if (!context.abortSignal?.aborted) reportError("loom: the auto-compact budget is not followed", error, context);
        }
      }),
    );
    return started;
  };
  return {
    again: () => {
      if (members.length) void start();
      else update([]);
      return () => cancel();
    },
    ready: async () => void (await start()),
  };
}
