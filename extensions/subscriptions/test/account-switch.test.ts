import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, TEST_PLACES, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, type HookApi } from "@earendil-works/pi-roam/v1/worker";
import { noteSwitch } from "../account-switch.worker.ts";
import { AutoSwitch } from "../auto-switch.ts";
import { AccountSwitched } from "../contract.ts";

const plugin = fileURLToPath(new URL("../", import.meta.url));

it("keeps the setting, and notes a switch once in the chat without telling the model", async () => {
  const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER, TEST_PLACES] }, context);
  try {
    const setting = <T>(
      ask: (at: { on(args: object, ctx: never): Promise<boolean>; set(args: { on: boolean }, ctx: never): Promise<null> }, ctx: never) => Promise<T>,
    ) => server.host.root(async (ctx) => ask((await ctx.get(AutoSwitch, {})) as never, ctx as never), context);
    assert.equal(await setting((at, ctx) => at.on({}, ctx)), false);
    await setting((at, ctx) => at.set({ on: true }, ctx));
    assert.equal(await setting((at, ctx) => at.on({}, ctx)), true);
    await setting((at, ctx) => at.set({ on: false }, ctx));
    assert.equal(await setting((at, ctx) => at.on({}, ctx)), false);

    const harness = await testHarness(server, { plugins: [plugin, TEST_PLACES] }, context);
    try {
      const seen: string[] = [];
      const answer = (text: string) => (request: { readonly messages: readonly unknown[] }) => {
        seen.push(JSON.stringify(request.messages));
        return fauxAssistantMessage(text);
      };
      harness.respond([answer("One."), answer("Two.")]);
      const { conversationId } = await harness.ask("First", context);
      const open = await harness.harness(context);
      const api = { conversationId, taskId: "task" } as unknown as HookApi;
      await noteSwitch(open, api, "other-account", context);
      await noteSwitch(open, api, "other-account", context);
      const conversation = await open.durable.conversation(conversationId, context);
      const { items } = (await conversation?.entries({}, 50, undefined, context)) ?? assert.fail("no conversation");
      const notes = items.filter(({ kind }) => kind === AccountSwitched.kind);
      assert.deepEqual(
        notes.map(({ data }) => data),
        [{ provider: "other-account" }],
      );
      await harness.ask("Second", context);
      assert.equal(seen.length, 2);
      assert.ok(!seen[1]?.includes("other-account"));
    } finally {
      await harness.close(context);
    }
  } finally {
    await server.close(context);
  }
});
