// Asks the chat's own model something outside the chat. The chat never shows it, but its usage counts it.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import { defineTask, recordUsage } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { codeView } from "./plugin.ts";

type Outcome = { readonly error?: string };
const ANSWER_MAX_TOKENS = 8000;
const KEPT = 50;

/** Prompts on their way to the task, by number. They hold code, so the task's stored input does not. */
const prompts = new Map<number, string>();
/** What the model said to them: not stored either. */
const said = new Map<number, string>();
let count = 0;

export const Ask = defineTask<{ readonly prompt: number }, { readonly phase: "ask" }, Outcome>({
  name: codeView.id("ask"),
  version: 1,
  initial: () => ({ phase: "ask" }),
  phases: {
    ask: async (task, runtime, context) => {
      const prompt = prompts.get(task.input.prompt);
      const chosen = (await runtime.agent(context)).model;
      const model = chosen && runtime.models.getModel(chosen.provider, chosen.modelId);
      const end = (result: Outcome) => ({ status: "terminal", outcome: { status: "completed", result } }) as const;
      if (prompt === undefined || !chosen || !model) return runtime.commit(() => end({ error: "This chat has no model to ask." }), context);
      const message = await runtime.models.completeSimple(
        model,
        { messages: [{ role: "user", content: prompt, timestamp: runtime.now() }] },
        { signal: runtime.signal, maxTokens: Math.min(ANSWER_MAX_TOKENS, model.maxTokens) },
      );
      const text = message.content.flatMap((part) => (part.type === "text" ? part.text : [])).join("");
      return runtime.commit(async (tx) => {
        await recordUsage(tx, runtime.conversationId, "models", `${chosen.provider}/${chosen.modelId}`, message.usage);
        // What broke off can still hold half an answer.
        const isWhole = message.stopReason !== "error" && message.stopReason !== "aborted" && text.trim() !== "";
        if (!isWhole) return end({ error: message.errorMessage ?? "The model gave no answer." });
        said.set(task.input.prompt, text);
        return end({});
      }, context);
    },
  },
  abort: (_task, runtime, context) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

/** The last answers, so that the same question costs nothing the second time. They go when the session sleeps. */
const answers = new Map<string, Promise<string>>();

export function ask(harness: OpenHarness, conversation: ConversationKey, prompt: string): Promise<string> {
  const key = `${conversation} ${prompt}`;
  const known = answers.get(key);
  if (known) return known;
  const answer = askModel(harness, conversation, prompt);
  answers.set(key, answer);
  answer.catch(() => answers.delete(key));
  const [oldest] = answers.keys();
  if (answers.size > KEPT && oldest !== undefined) answers.delete(oldest);
  return answer;
}

/** Not in the context of who asks: the answer is paid for, so it is kept when they leave. */
async function askModel(harness: OpenHarness, conversation: ConversationKey, prompt: string): Promise<string> {
  await harness.ready(context);
  const chat = await harness.durable.conversation(conversationId(conversation), context);
  if (!chat) throw new Error("This chat is gone.");
  const id = count++;
  prompts.set(id, prompt);
  try {
    // In the background, so that the chat does not look busy.
    const task = await chat.commit(
      (tx) => tx.createTask(Ask, { prompt: id }, { ownership: { kind: "conversation" }, background: true, abandonOnRestart: true }),
      context,
    );
    const { outcome } = (await harness.durable.waitForTask(task, context)).state;
    if (outcome.status !== "completed") throw new Error(outcome.status === "failed" ? outcome.error.message : "Stopped.");
    const text = said.get(id);
    if (text === undefined) throw new Error(outcome.result.error ?? "The model gave no answer.");
    return text;
  } finally {
    prompts.delete(id);
    said.delete(id);
  }
}
