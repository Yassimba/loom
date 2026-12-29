// Worker facet for `yassimba.subscriptions`: exposes `yassimba__subscriptions__status` (redacted quota windows,
// pacing, and prepaid balances) in Code Mode,
// and moves a chat on when its Claude account is at its limit (`account-switch.worker.ts`).

import { arr, bool, contribute, defineFacet, obj, opt, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { chord, defineExtension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins, HeldThings, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { accountSwitch } from "./account-switch.worker.ts";
import { SubscriptionAccountSchema, SubscriptionsWorkerReader } from "./contract.ts";
import { subscriptionsPlugin } from "./plugin.ts";

export default defineFacet((host: import("@earendil-works/pi-roam/v1").FacetHost<PiRoamPrincipal>) => {
  contribute(host, subscriptionsPlugin.id("tools"), (self) => {
    const _session = self.registry(WorkerRuntime).value.session;

    const statusTool = defineTool({
      name: "yassimba__subscriptions__status",
      description:
        "Read this session’s available AI provider subscription quota windows, remaining percentages, reset times, and prepaid credit balances (redacted; zero credentials). For openai, usage is null: https://chatgpt.com/settings/usage shows the account signed in to your browser. Only openai-codex reports Codex limits.",
      parameters: obj({
        refresh: opt(bool()),
        providerId: opt(ProviderId),
      }),
      structuredOutputSchema: obj({ accounts: arr(SubscriptionAccountSchema) }),
      replay: "safe",
      execute: async ({ refresh, providerId }, _api, context) =>
        answered(
          await chord(async (ctx) => {
            const reader = await ctx.get(SubscriptionsWorkerReader, {});
            const { accounts } = await reader.list({ ...(refresh !== undefined ? { refresh } : {}), ...(providerId !== undefined ? { providerId } : {}) }, ctx);
            return { accounts };
          }, context),
        ),
    });

    const extension = defineExtension({
      name: subscriptionsPlugin.id("extension"),
      namespace: {
        name: "yassimba__subscriptions",
        description: "Provider subscription & credit meters: inspect quota windows and remaining percentages.",
      },
      tools: [statusTool],
    });

    const held = self.registry(HeldThings);
    const harness = self.registry(SessionHarness);
    const settings = self.registry(SessionSettings);
    const chosenModel = (conversation: ConversationKey) => (settings.value?.known ? settings.value.conversations.get(conversation)?.model : undefined);
    self.contribute(HarnessPlugins, [extension, accountSwitch({ held: () => held.value, harness: () => harness.value, chosenModel })]);
  });
});
