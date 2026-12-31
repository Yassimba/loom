import type { Context, Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { withAbortSignal, withTicks } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationKey, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { chord, defineExtension, GenerationTask, type HookApi, hook } from "@earendil-works/pi-roam/v1/worker";
import type { Holding, OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { createClaudeSwitch } from "./claude-switch.ts";
import { AccountSwitched, SubscriptionsWorkerReader } from "./contract.ts";
import { subscriptionsPlugin } from "./plugin.ts";

/** The refused request waits for the switch this long at most. */
const SWITCH_MS = 12_000;

/**
 * Moves a conversation whose Claude account is at its limit to the next account, where an owner turned that on, and says so
 * in the chat. Pi reads the model again for each retry, so its own retry then answers there.
 */
export function accountSwitch({
  held,
  harness,
  chosenModel,
}: {
  readonly held: () => Holding | undefined | null;
  readonly harness: () => OpenHarness | undefined;
  readonly chosenModel: (conversation: ConversationKey) => ModelChoice | null | undefined;
}) {
  const nextAccount = createClaudeSwitch();
  return defineExtension({
    name: subscriptionsPlugin.id("account-switch"),
    hooks: [
      hook(GenerationTask, {
        afterResponse: async (message, api, context) => {
          if (message.stopReason !== "error") return;
          const { model, thinkingLevel } = await api.agent(context);
          if (model === undefined) return;
          const conversation = conversationKey(api.conversationId);
          const isStillChosen = () => {
            const chosen = chosenModel(conversation);
            return !chosen || (chosen.provider === model.provider && chosen.model === model.modelId);
          };
          const move = async (ctx: Ctx<PiRoamPrincipal>) => {
            const configure = withTicks(held()?.agent, "configure");
            if (configure === undefined) return undefined;
            const reader = await ctx.get(SubscriptionsWorkerReader, {});
            const next = await nextAccount(
              { error: message.errorMessage, provider: model.provider, model: model.modelId, at: api.now(), isStillChosen },
              {
                accounts: () => reader.list({}, ctx),
                latest: async (providerId) => (await reader.list({ providerId, refresh: true }, ctx)).accounts[0],
                offers: (provider, modelId) => api.models.getModel(provider, modelId) !== undefined,
              },
            );
            if (next === undefined) return undefined;
            const choice = { provider: next, model: model.modelId as ModelChoice["model"], thinking: thinkingLevel };
            await configure.setModel({ conversation, model: choice }, ctx);
            return next;
          };
          try {
            const next = await chord(move, withAbortSignal(AbortSignal.timeout(SWITCH_MS), context));
            if (next !== undefined) await noteSwitch(harness(), api, next, context);
          } catch (error) {
            // The chat goes on as without the switch: Pi shows the limit.
            if (context.abortSignal?.aborted) throw error;
            console.warn("yassimba.subscriptions: could not move a chat to another Claude account", error);
          }
        },
      }),
    ],
  });
}

/** Writes in the chat which account it goes on with. The model never reads it. */
export async function noteSwitch(
  harness: OpenHarness | undefined,
  { conversationId, taskId }: Pick<HookApi, "conversationId" | "taskId">,
  provider: string,
  context: Context,
): Promise<void> {
  const conversation = await harness?.durable.conversation(conversationId, context);
  await conversation?.submit(
    { type: "write", requestId: `${AccountSwitched.kind}:${taskId}:${provider}`, entry: { kind: AccountSwitched.kind, data: { provider } } },
    context,
  );
}
