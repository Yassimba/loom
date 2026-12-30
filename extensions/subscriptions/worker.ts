import { arr, bool, contribute, defineFacet, obj, opt, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { chord, defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins, HeldThings, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { accountSwitch } from "./account-switch.worker.ts";
import { SubscriptionAccountSchema, SubscriptionsWorkerReader } from "./contract.ts";
import { subscriptionsPlugin } from "./plugin.ts";

export default defineFacet((host: import("@earendil-works/pi-roam/v1").FacetHost<PiRoamPrincipal>) => {
  contribute(host, subscriptionsPlugin.id("tools"), (self) => {
    const statusTool = defineTool({
      name: "yassimba__subscriptions__status",
      description:
        "Read the limits of the AI subscriptions this session can use: the percentage used, reset times and prepaid credit. Returns no credentials. For openai, usage is null: https://chatgpt.com/settings/usage shows the account signed in to your browser. Only openai-codex reports Codex limits.",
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
        description: "See how much is used and left of AI subscriptions and credits.",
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
