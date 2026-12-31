// The accounts of model providers that Loom has no reader for, and another plugin does.
import { BACKGROUND_CONTEXT, checkValue, type Host, type PiRoamPrincipal, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { SubscriptionUsageError } from "./adapters.ts";
import type { UsageFailure, UsageSource } from "./contract.server.ts";
import { type SubscriptionUsage, SubscriptionUsageSchema } from "./contract.ts";
import type { AccountIdentity, MeteredAccount } from "./service.ts";

const READ_TIMEOUT_MS = 15_000;

/** What other plugins offer to read, and the host to ask them on. */
export type PluginUsage = {
  readonly sources: readonly UsageSource[];
  readonly host: Pick<Host<PiRoamPrincipal>, "root">;
};

/** The account that other plugins may read; `null` where none reads its kind of provider. */
export function pluginAccount(identity: Omit<AccountIdentity, "provider">, { sources, host }: PluginUsage): MeteredAccount | null {
  const ofKind = sources.filter(({ kind }) => kind === identity.thingKind);
  if (ofKind.length === 0) return null;
  return {
    ...identity,
    provider: "other",
    // The key is the plugin's, so nobody here can tell when it changes.
    signIn: "",
    readUsage: async () => {
      const answer = await firstAnswer(identity.providerId, ofKind, host);
      return answer === null ? null : checkedUsage(answer);
    },
  };
}

/** The answer of the first source that knows `provider`. Throws only when none does and one of them failed. */
async function firstAnswer(provider: ProviderId, sources: readonly UsageSource[], host: PluginUsage["host"]): Promise<SubscriptionUsage | UsageFailure | null> {
  const failures: unknown[] = [];
  for (const source of sources) {
    try {
      // Not in the caller's context: others wait for the same answer, also once the page that asked is closed.
      const context = withAbortSignal(AbortSignal.timeout(READ_TIMEOUT_MS), BACKGROUND_CONTEXT);
      const answer = await host.root((server) => source.read(provider, server), context);
      if (answer !== null) return answer;
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw failures[0];
  return null;
}

/** One bad value from another plugin would keep every account from the page. */
function checkedUsage(answer: SubscriptionUsage | UsageFailure): SubscriptionUsage {
  if ("error" in answer) throw new SubscriptionUsageError(answer.error, answer.retryAfterSeconds);
  if (checkValue(SubscriptionUsageSchema, answer) !== undefined) {
    throw new SubscriptionUsageError("The plugin that reads this usage sent data that Loom can't read.");
  }
  return answer;
}
