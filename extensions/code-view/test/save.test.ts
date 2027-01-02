import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, sessionOf, ThingsList, type TypedPath, until } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  builtInPlugin,
  owner,
  type PagePerson,
  TEST_MODEL_PROVIDER,
  type TestServer,
  testHarness,
  testServer,
  within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { Helper } from "../own.ts";
import { CODEMIRROR } from "./codemirror.ts";

const node = Number(process.versions.node.split(".")[0]);
describe("code view in Pi Roam", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const loom = mkdtempSync(join(tmpdir(), "code-view-save-"));
  const app = realpathSync(mkdtempSync(join(tmpdir(), "code-view-save-app-")));
  const outside = mkdtempSync(join(tmpdir(), "code-view-outside-"));
  const file = join(app, "login.ts");
  const secret = join(outside, "secret.ts");
  let server: TestServer;
  let me: PagePerson;
  let session: SessionId;
  let conversation: ConversationKey;

  const save = async (path: string, was: string, text: string) =>
    (await server.client(me, context)).root(async (ctx) => (await ctx.get(Helper, { session })).save!({ conversation, path, was, text }, ctx), context);

  before(async () => {
    const root = resolve(import.meta.dirname, "../../..");
    const packages = ["diff", "lucide", "vscode-jsonrpc", ...CODEMIRROR].map((name) => `node_modules/${name}`);
    for (const path of ["extensions/code-view", "extensions/genui", "extensions/whiteboard/use-dark.ts", ...packages])
      cpSync(join(root, path), join(loom, path), { recursive: true });
    const chord = { plugins: ["extensions/code-view", "extensions/genui"] };
    writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", workspaces: ["extensions/code-view"], chord }));

    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: app });
    git("init", "-q", "-b", "main");
    writeFileSync(file, "old\n");
    writeFileSync(join(app, "committed.ts"), "done\n");
    git("add", "-A");
    git("commit", "-qm", "Start");
    writeFileSync(secret, "secret\n");
    symlinkSync(secret, join(app, "link.ts"));

    server = await testServer({ plugins: [loom, TEST_MODEL_PROVIDER] }, context);
    me = await owner(server, context);
    session = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: me.person } as const;
      const input = { folder: app as TypedPath };
      const { workspace } = await makeWorkspace(things, Project, { workspace: await things.pi({}, ctx), name: "App", input, by }, ctx);
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name: "Login", input: {}, by }, ctx)).workspace);
    }, context);
    conversation = await (await server.client(me, context)).root(async (ctx) => {
      const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
      const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
      const { main } = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
      return (await until(main, (key) => key !== null, within("its conversation", ctx)))!;
    }, context);
  });

  after(async () => {
    await server?.close(context);
    for (const dir of [loom, app, outside]) rmSync(dir, { recursive: true, force: true });
  });

  it("tells the agent to take the panes along to another worktree", async () => {
    const agent = await testHarness(server, { plugins: [loom, builtInPlugin("environments")] }, context);
    try {
      agent.respond([fauxAssistantMessage([fauxText("Hello.")])]);
      await agent.ask("Hello", context);
      assert.match(agent.sections().get("worktrees") ?? "", /set your `location` to its full path/);
    } finally {
      await agent.close(context);
    }
  });

  it("writes a file that is not committed", async () => {
    writeFileSync(file, "mine\n");
    assert.deepEqual(await save("login.ts", "mine\n", "newer\n"), { kind: "saved" });
    assert.equal(readFileSync(file, "utf8"), "newer\n");
  });

  it("never writes over what someone else changed meanwhile", async () => {
    writeFileSync(file, "theirs\n");
    assert.deepEqual(await save("login.ts", "mine\n", "newer\n"), { kind: "changedMeanwhile" });
    assert.equal(readFileSync(file, "utf8"), "theirs\n");
  });

  it("refuses a file without uncommitted changes", async () => {
    await assert.rejects(save("committed.ts", "done\n", ""), /no uncommitted changes/);
    assert.equal(readFileSync(join(app, "committed.ts"), "utf8"), "done\n");
  });

  it("writes nothing outside the repository, also not through a link", async () => {
    for (const path of ["link.ts", `../${basename(outside)}/secret.ts`]) await assert.rejects(save(path, "secret\n", ""), /not in this repository/);
    assert.equal(readFileSync(secret, "utf8"), "secret\n");
  });
});
