// Its API for other plugins' server code: `@yassimba/loom/subscriptions`.

import type { Ctx, KindName, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import type { SubscriptionUsage } from "./contract.ts";
import { subscriptionsPlugin } from "./plugin.ts";

export type { SubscriptionUsage, UsageWindow } from "./contract.ts";

/** Why the usage couldn't be read. People and agents read `error` as it is, so it never holds a key. */
export type UsageFailure = { readonly error: string; readonly retryAfterSeconds?: number };

/** Reads the usage of model providers that Loom has no reader for. */
export type UsageSource = {
  /** The kind of the providers it reads. Loom's own reader of a kind goes first. */
  readonly kind: KindName;
  /**
   * The usage of `provider` now; `null`: not one this source knows. Loom keeps an answer for some minutes, but asks again
   * after a `null` every minute, so answer that without a request. `ctx` is the server's own and ends after 15 seconds.
   * People see a returned `UsageFailure`. After a throw the next source is asked, and if none knows the provider, people
   * see only that it failed, as an error's text can hold a key.
   */
  read(provider: ProviderId, ctx: Ctx<PiRoamPrincipal>): Promise<SubscriptionUsage | UsageFailure | null>;
};

/** Every plugin's sources, by plugin name. The first that knows a provider answers for it. */
export const UsageSources = subscriptionsPlugin.registry<readonly UsageSource[], readonly UsageSource[]>("usage-sources", { version: 1 });
