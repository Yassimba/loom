import type { Context, Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { withAbortSignal, withTicks } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationKey, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { chord, defineExtension, GenerationTask, type HookApi, hook } from "@earendil-works/pi-roam/v1/worker";
import type { Holding, OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { AccountSwitched, SubscriptionsWorkerReader } from "./contract.ts";
import { isLimitRefusal, nextAccounts } from "./next-account.ts";
import { subscriptionsPlugin } from "./plugin.ts";

/** How long an account that refused a request is passed over. */
const REFUSED_MS = 5 * 60_000;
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
  const refusedUntil = new Map<string, number>();
  return defineExtension({
    name: subscriptionsPlugin.id("account-switch"),
    hooks: [
      hook(GenerationTask, {
        afterResponse: async (message, api, context) => {
          if (message.stopReason !== "error" || !isLimitRefusal(message.errorMessage)) return;
          const { model, thinkingLevel } = await api.agent(context);
          if (model === undefined) return;
          const conversation = conversationKey(api.conversationId);
          const chosen = chosenModel(conversation);
          // Someone chose another model while the request ran.
          if (chosen && (chosen.provider !== model.provider || chosen.model !== model.modelId)) return;
          refusedUntil.set(model.provider, api.now() + REFUSED_MS);
          const configure = withTicks(held()?.agent, "configure");
          if (configure === undefined) return;
          const refused = new Set([...refusedUntil].flatMap(([id, until]) => (until > api.now() ? [id] : [])));
          const move = async (ctx: Ctx<PiRoamPrincipal>) => {
            const reader = await ctx.get(SubscriptionsWorkerReader, {});
            const { accounts, autoSwitch } = await reader.list({}, ctx);
            if (!autoSwitch) return undefined;
            const next = nextAccounts(accounts, { from: model.provider, model: model.modelId, refused }).find(
              (provider) => api.models.getModel(provider, model.modelId) !== undefined,
            );
            if (next === undefined) return undefined;
            await configure.setModel(
              {
                conversation,
                model: {
                  provider: next,
                  model: model.modelId as ModelChoice["model"],
                  thinking: thinkingLevel,
                },
              },
              ctx,
            );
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
