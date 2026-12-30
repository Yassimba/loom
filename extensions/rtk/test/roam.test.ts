import assert from "node:assert/strict";
import { chmodSync, cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import {
  type Ctx,
  BACKGROUND_CONTEXT as context,
  idOf,
  type PiRoamPrincipal,
  sessionOf,
  ThingsList,
  until,
  uuidv7,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  callAnswer,
  ids,
  owner as machineOwner,
  type PagePerson,
  TEST_MODEL_PROVIDER,
  type TestServer,
  testHarness,
  testModelProvider,
  testServer,
  within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const loom = mkdtempSync(join(tmpdir(), "rtk-roam-"));
cpSync(resolve(import.meta.dirname, ".."), join(loom, "plugin"), { recursive: true });
writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", chord: { plugins: ["plugin"] } }));
// A stand-in, as CI has no rtk.
writeFileSync(join(loom, "rtk"), "#!/bin/sh\necho 'echo short'\nexit 3\n");
chmodSync(join(loom, "rtk"), 0o755);

const node = Number(process.versions.node.split(".")[0]);
describe("an agent in Pi Roam", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  const { PATH } = process.env;
  let server: TestServer;
  let owner: PagePerson;
  before(async () => {
    process.env.PATH = `${loom}${delimiter}${PATH}`;
    server = await testServer({ plugins: [loom, TEST_MODEL_PROVIDER] }, context);
    owner = await machineOwner(server, context);
  });
  after(async () => {
    process.env.PATH = PATH;
    await server?.close(context);
    rmSync(loom, { recursive: true, force: true });
  });

  /** What the chat keeps of an agent that calls `tool` once: the call and its result. */
  async function chatAfter(tool: string, args: Record<string, string>) {
    const by = { kind: "person", person: owner.person } as const;
    const workspace = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const input = { folder: ids.folder(loom) };
      return (await makeWorkspace(things, Project, { workspace: await things.pi({}, ctx), name: tool, input, by }, ctx)).workspace;
    }, context);
    const provider = await testModelProvider(server, { workspace, by: owner, script: [callAnswer(tool, args), "Done."] }, context);
    const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
    const session = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name: "Work", input: { model }, by }, ctx)).workspace);
    }, context);
    return (await server.client(owner, context)).root(async (ctx: Ctx<PiRoamPrincipal>) => {
      const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
      const [row] = (await until(things.list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
      assert.ok(row);
      const thing = idOf(AgentKind, row);
      assert.ok(thing);
      const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
      const conversation = await until(agent.main, (main) => main !== null, within("the conversation", ctx));
      assert.ok(conversation);
      const feed = await ctx.get(AgentConversation, { session, conversation });
      await withTicks(feed, "send")?.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
      const read = withTicks(feed, "read");
      assert.ok(read);
      const messages = (view: unknown) => (view as ConversationView | null)?.entries.flatMap(({ model }) => model ?? []) ?? [];
      const done = (view: unknown) => JSON.stringify(messages(view)).includes('"Done."');
      const all = messages(await until(read.view, done, within("the answer", ctx)));
      const kept = (role: string) => JSON.stringify(all.find((message) => message.role === role)?.content);
      return { called: kept("assistant"), result: kept("toolResult") };
    }, context);
  }

  test("gets the shorter output, while the chat keeps the command as the agent wrote it", async () => {
    const { called, result } = await chatAfter("bash", { command: "echo long" });
    assert.match(result, /short/);
    assert.match(called, /"command":"echo long"/);
  });

  test("gets the whole output in a script", async () => {
    const { result } = await chatAfter("codemode", { code: 'return (await tools.bash({ command: "echo long" })).output' });
    assert.match(result, /long/);
  });

  test("is told how to get the whole output", async () => {
    const session = await testHarness(server, { plugins: [loom] }, context);
    session.respond([fauxAssistantMessage([fauxText("Hi.")])]);
    await session.ask("Hi", context);
    assert.match(session.sections().get("rtk") ?? "", /RTK_DISABLED=1/);
    await session.close(context);
  });
});
