import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";
import {
  type Ctx,
  BACKGROUND_CONTEXT as context,
  idOf,
  type PiRoamPrincipal,
  type SessionId,
  sessionOf,
  ThingsList,
  type TypedPath,
  until,
  Workspace,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { type ExpandAt, MentionExpanders } from "@earendil-works/pi-roam/v1/worker/mentions";
import { Beads } from "../contract.ts";
import { BeadMention } from "../mention.ts";
import { findProgram } from "../src/program.ts";
import { REACT_FLOW } from "./react-flow.ts";

const program = findProgram(
  (process.env.PATH ?? "")
    .split(delimiter)
    .filter((it) => !it.includes(".agent-bin"))
    .join(delimiter),
);
const node = Number(process.versions.node.split(".")[0]);
const skip = node < 26 ? "Roam's session workers need Node 26" : program === undefined && "br is not installed";

describe("the beads of a project", { skip }, () => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const loom = mkdtempSync(join(tmpdir(), "beads-plugin-"));
  // The native one also spells out a short Windows name such as RUNNER~1, as Roam does.
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "beads-home-")));
  const app = join(home, "app");
  const ownBr = join(home, ".local/bin", basename(program ?? "br"));
  const { HOME, USERPROFILE, SHELL, APPDATA, LOCALAPPDATA } = process.env;
  let server: TestServer;
  let me: PagePerson;
  let machine: MachineId;
  let project: WorkspaceId;

  const br = (...args: string[]) => JSON.parse(execFileSync(ownBr, [...args, "--json"], { cwd: app, encoding: "utf8" }));
  const bead = (id: string) => br("show", id)[0];
  type Root = Ctx<PiRoamPrincipal>;
  const asMe = async <T>(act: (ctx: Root) => Promise<T>) => (await server.client(me, context)).root(act, context);
  /** Reads br again first, for what the test just did in the terminal. */
  const held = async (ctx: Root) => {
    const beads = await ctx.get(Beads, {});
    await beads.refresh!({}, ctx);
    return beads;
  };
  const withBeads = <T>(act: (beads: Awaited<ReturnType<typeof held>>, ctx: Root) => Promise<T>) => asMe(async (ctx) => act(await held(ctx), ctx));
  const chat = (name: string) =>
    server.host.root(async (ctx) => {
      const by = { kind: "person", person: me.person } as const;
      return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, { workspace: project, name, input: {}, by }, ctx)).workspace);
    }, context);
  /** Waits until a message in the chat has these words. */
  const heard = (session: SessionId, words: string) =>
    asMe(async (ctx) => {
      const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
      const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
      const { main } = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
      const conversation = await until(main, (key) => key !== null, within("its conversation", ctx));
      const feed = await ctx.get(AgentConversation, { session, conversation: conversation! });
      const giveUp = within(`"${words}" in the chat`, ctx);
      while (!JSON.stringify(await feed.entries!({ limit: 50 }, giveUp)).includes(words)) await setTimeout(100);
    });

  before(async () => {
    const root = resolve(import.meta.dirname, "../../..");
    const packages = ["@dagrejs", ...REACT_FLOW].map((name) => `node_modules/${name}`);
    for (const path of ["hosts/proxy.ts", "extensions/beads", "extensions/genui", "extensions/whiteboard", ...packages])
      cpSync(join(root, path), join(loom, path), { recursive: true });
    const chord = { plugins: ["extensions/beads", "extensions/genui"] };
    writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", workspaces: ["extensions/beads"], chord }));
    mkdirSync(app, { recursive: true });
    mkdirSync(dirname(ownBr), { recursive: true });
    cpSync(realpathSync(program as string), ownBr);
    writeFileSync(join(home, ".profile"), "");
    Object.assign(process.env, { HOME: home, USERPROFILE: home, SHELL: "/bin/sh" });
    if (process.platform === "win32") {
      Object.assign(process.env, { APPDATA: join(home, "AppData/Roaming"), LOCALAPPDATA: join(home, "AppData/Local") });
      for (const name of ["Roaming", "Local"]) mkdirSync(join(home, "AppData", name), { recursive: true });
    }
    server = await testServer({ plugins: [loom, TEST_MODEL_PROVIDER] }, context);
    me = await owner(server, context);
    machine = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: me.person } as const;
      const input = { folder: app as TypedPath };
      const made = await makeWorkspace(things, Project, { workspace: await things.pi({}, ctx), name: "App", input, by }, ctx);
      project = made.workspace;
      return (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId;
    }, context);
    await withBeads((beads, ctx) => beads.setUp!({ project: app }, ctx));
  });

  after(async () => {
    await server?.close(context);
    for (const [name, value] of Object.entries({ HOME, USERPROFILE, SHELL, APPDATA, LOCALAPPDATA })) if (value !== undefined) process.env[name] = value;
    for (const dir of [loom, home]) rmSync(dir, { recursive: true, force: true });
  });

  it("does not write over what somebody else wrote", async () => {
    const { id, updated_at } = br("create", "--title=Which colour?", "--description=First");
    const edit = (updatedAt: string, description: string) =>
      withBeads((beads, ctx) => beads.edit!({ project: app, id, updatedAt, title: "Which colour?", description, acceptance: "", priority: 2 }, ctx));
    br("update", id, "--description=From the terminal");
    await assert.rejects(edit(updated_at, "Mine"));
    assert.equal(bead(id).description, "From the terminal");
    await edit(bead(id).updated_at, "Mine");
    assert.equal(bead(id).description, "Mine");
  });

  it("gives an answer to the chat that asked, and to the bead", async () => {
    const [session, other] = [await chat("Lamp chat"), await chat("Wire chat")];
    const { id } = br("create", "--title=How bright?", "--labels=human");
    br("update", id, "--status=in_progress", `--assignee=pi-${other}`, `--add-label=pi-${session}`);
    br("comments", "add", id, "--message=How bright?", `--actor=pi-${session}`);
    await withBeads((beads, ctx) => beads.answer!({ project: app, id, text: "Enough to read" }, ctx));
    assert.deepEqual([bead(id).labels, bead(id).comments.at(-1).text], [[`pi-${session}`], "Enough to read"]);
    await heard(session, "Enough to read");
  });

  it("puts a chat on a bead, takes it off again, and shows what the bead unblocks", async () => {
    const { id } = br("create", "--title=Buy paint");
    const { id: next } = br("create", "--title=Paint the bridge");
    br("dep", "add", next, id);
    const session = await chat("Paint chat");
    const put = (on: boolean) => withBeads((beads, ctx) => beads.assign!({ project: app, id, session, on }, ctx));
    await put(true);
    assert.deepEqual([bead(id).status, bead(id).labels], ["in_progress", [`pi-${session}`]]);
    const { unblocks } = await withBeads((beads, ctx) => beads.show!({ project: app, id }, ctx));
    assert.deepEqual(
      unblocks.map((it) => it.id),
      [next],
    );
    await put(false);
    assert.deepEqual([bead(id).status, bead(id).labels ?? []], ["open", []]);
  });

  it("resumes a bead in a new chat when its own is gone, or it had none in Pi", async () => {
    const gone = "01234567-89ab-cdef-0123-456789abcdef";
    for (const assignee of [`pi-${gone}`, `claude-${gone}`]) {
      const { id } = br("create", "--title=Dig the tunnel");
      br("update", id, "--status=in_progress", `--assignee=${assignee}`);
      const { session } = await withBeads((beads, ctx) => beads.resume!({ project: app, id }, ctx));
      assert.deepEqual([bead(id).status, bead(id).assignee], ["in_progress", `pi-${session}`]);
      await heard(session, "Work on ");
    }
  });

  it("starts a chat that has the bead, and a new one once that chat is archived", async () => {
    const create = { project: app, title: "Load the map", description: "", type: "task", priority: 2 } as const;
    const { id } = await withBeads((beads, ctx) => beads.create!(create, ctx));
    const { session } = await withBeads((beads, ctx) => beads.start!({ project: app, id, session: null }, ctx));
    assert.deepEqual([bead(id).status, bead(id).assignee], ["in_progress", `pi-${session}`]);
    const resume = () => withBeads((beads, ctx) => beads.resume!({ project: app, id }, ctx));
    assert.equal((await resume()).session, session);
    await heard(session as SessionId, "Go on with ");
    await asMe(async (ctx) => {
      const { info } = await ctx.get(Workspace, { workspace: session as SessionId });
      const parent = (await until(info, (it) => it.present, ctx)).parent!;
      await (await ctx.get(Workspace, { workspace: parent })).archiveWorkspace!({ workspace: session as SessionId, archived: true }, ctx);
    });
    const next = (await resume()).session;
    assert.notEqual(next, session);
    assert.equal(bead(id).assignee, `pi-${next}`);
  });

  it("tells an agent its name in br, only where there are beads", async () => {
    const told = async (folder: string) => {
      const plugins = [join(loom, "extensions/beads"), builtInPlugin("environments")];
      const agent = await testHarness(server, { plugins, location: { machine, folder: folder as TypedPath } as Location }, context);
      try {
        await agent.ask("Hello", context);
        return { said: agent.sections().get("beads"), session: agent.session };
      } finally {
        await agent.close(context);
      }
    };
    const { said, session } = await told(app);
    assert.ok(said?.includes(`--actor pi-${session}\``), said);
    assert.equal((await told(dirname(ownBr))).said, undefined);
  });

  it("gives an agent the text of a bead that a message names", async () => {
    const { id } = br("create", "--title=Show the time", "--description=Below the **map**");
    const location = { machine, folder: app as TypedPath } as Location;
    const plugins = [join(loom, "extensions/beads"), builtInPlugin("environments"), builtInPlugin("mentions")];
    const agent = await testHarness(server, { plugins, location }, context);
    try {
      const expanders = await until(await agent.host.registry(MentionExpanders, context), (all) => all.has(BeadMention.name), context);
      const at = { tools: async () => ({ location, env: new NodeExecutionEnv({ cwd: app }) }) } as unknown as ExpandAt;
      const { worker } = expanders.get(BeadMention.name)!.value;
      const expand = (bead: string) => worker.expand({ machine, folder: app, id: bead }, at, { bytes: 10_000, lines: 100, images: 0 }, context as never);
      assert.match(JSON.stringify(await expand(id)), /Below the \*\*map\*\*/);
      assert.equal((await expand("app-gone")).kind, "failed");
    } finally {
      await agent.close(context);
    }
  });
});
