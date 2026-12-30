import type { Context, Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { withAbortSignal, withTicks } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationKey, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { chord, defineExtension, GenerationTask, type HookApi, hook } from "@earendil-works/pi-roam/v1/worker";
import type { Holding, OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { AccountSwitched, SubscriptionsWorkerReader } from "./contract.ts";
import { accountsAtNoExtraCost, isLimitRefusal } from "./next-account.ts";
import { subscriptionsPlugin } from "./plugin.ts";

const REFUSED_MS = 5 * 60_000;
const SWITCH_MS = 12_000;

/** Pi reads the model again for each retry, so its own retry uses the new account. */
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
          if (chosen && (chosen.provider !== model.provider || chosen.model !== model.modelId)) return;
          refusedUntil.set(model.provider, api.now() + REFUSED_MS);
          const configure = withTicks(held()?.agent, "configure");
          if (configure === undefined) return;
          const refused = new Set([...refusedUntil].flatMap(([id, until]) => (until > api.now() ? [id] : [])));
          const move = async (ctx: Ctx<PiRoamPrincipal>) => {
            const reader = await ctx.get(SubscriptionsWorkerReader, {});
            const { accounts, autoSwitch } = await reader.list({}, ctx);
            if (!autoSwitch) return undefined;
            const next = accountsAtNoExtraCost(accounts, { from: model.provider, model: model.modelId, refused }).find(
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
            if (context.abortSignal?.aborted) throw error;
            console.warn("yassimba.subscriptions: can't move a chat to another Claude account", error);
          }
        },
      }),
    ],
  });
}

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
