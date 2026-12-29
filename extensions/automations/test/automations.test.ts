// A real Pi Roam whose agent answers from a script: people ask, runs start, and the session shows what came of it.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import {
  type Ctx,
  BACKGROUND_CONTEXT as context,
  contribute,
  defineFacet,
  idOf,
  invalid,
  PI_WORKSPACE,
  type PiRoamPrincipal,
  type SessionId,
  type Static,
  sessionOf,
  ThingsList,
  until,
  uuidv7,
  Workspace,
  type WorkspaceId,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Forward, ForwardId, MachineForwards } from "@earendil-works/pi-roam/v1/ports";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { ForwardCarriers } from "@earendil-works/pi-roam/v1/server/ports";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  callAnswer,
  ids,
  owner as machineOwner,
  type PagePerson,
  person,
  TEST_MODEL_PROVIDER,
  type TestServer,
  testModelProvider,
  testServer,
  within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { AutomationKind, MANAGE_TOOL, type Run, SET_TOOL } from "../contract.ts";
import { dayOf } from "../src/draft.ts";

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const loom = mkdtempSync(join(tmpdir(), "automations-"));
const root = resolve(import.meta.dirname, "../../..");
for (const path of ["hosts/asker.ts", "extensions/automations", "node_modules/openworkflow", "node_modules/cron-parser", "node_modules/luxon"])
  cpSync(join(root, path), join(loom, path), { recursive: true });
writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", workspaces: ["extensions/*"], chord: { plugins: ["extensions/automations"] } }));

function known<T>(value: T | null | undefined): T {
  assert.ok(value !== null && value !== undefined);
  return value;
}

/** What Radius does for a Pi that is signed in: gives a port an address on the internet. Here that is the port itself. */
let forwards: Forward[] = [];
let signedIn = true;
const machineForwards = (): MachineForwards => ({ status: signedIn ? { kind: "ready" } : { kind: "none" }, forwards });
const standInRadius = defineFacet((host) => {
  contribute(host, "stand-in.radius.carrier", (self) => {
    self.contribute(ForwardCarriers, [
      {
        kind: ThisDevice.name,
        follow: async () => ({ value: machineForwards(), detach: () => {} }),
        read: async () => machineForwards(),
        open: async (_machine, { port, name = "", public: open = false, opened }) => {
          if (!signedIn) throw invalid("args", "radius: signed out");
          // Radius takes a moment, and the agent must not say the address before.
          await new Promise((done) => setTimeout(done, 300));
          const url = `http://127.0.0.1:${port}`;
          const forward = { forward: "abc" as ForwardId, port, name, public: open, opened, url, publicUrl: open ? url : null };
          forwards = [forward];
          return forward;
        },
        setPublic: async () => known(forwards[0]),
        close: async () => {
          forwards = [];
        },
      },
    ]);
  });
});

const node = Number(process.versions.node.split(".")[0]);
describe("automations", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let server: TestServer;
  let owner: PagePerson;
  let session: SessionId;
  let workspace: WorkspaceId;

  beforeEach(async () => {
    forwards = [];
    signedIn = true;
    server = await testServer(
      { plugins: [loom, TEST_MODEL_PROVIDER], leaveOut: ["radius"], facets: [{ name: "stand-in.radius", facet: standInRadius }] },
      context,
    );
    owner = await machineOwner(server, context);
  });
  afterEach(async () => {
    const errors = [...server.errors];
    await server.close(context);
    assert.deepEqual(errors, []);
  });
  after(() => rmSync(loom, { recursive: true, force: true }));

  /** A session whose agent gives `script`'s answers in turn. */
  async function open(script: string[]) {
    await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const pi = await things.pi({}, ctx);
      const by = { kind: "person", person: owner.person } as const;
      const provider = await testModelProvider(server, { workspace: pi, by: owner, script }, context);
      const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
      ({ workspace } = await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Work", input: { model }, by }, ctx));
      session = sessionOf(workspace);
    }, context);
  }
  const asOwner = async <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => (await server.client(owner, context)).root(act, context);
  async function talk<T>(act: (feed: Awaited<ReturnType<typeof feedOf>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) {
    return asOwner(async (ctx) => act(await feedOf(ctx), ctx));
  }
  async function feedOf(ctx: Ctx<PiRoamPrincipal>) {
    const things = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
    const row = known((await until(things.list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows[0]);
    const agent = await ctx.get(AgentKind.contract, { workspace, thing: known(idOf(AgentKind, row)) });
    const main = known(await until(agent.main, (key) => key !== null, within("its conversation", ctx)));
    return ctx.get(AgentConversation, { session, conversation: main });
  }
  const say = (text: string) => talk((feed, ctx) => known(withTicks(feed, "send")).submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx));
  /** Waits until the conversation holds every one of `words`; all of it as text. */
  const heard = (...words: string[]) =>
    talk(async (feed, ctx) => {
      const textOf = (view: unknown) => JSON.stringify((view as ConversationView | null)?.entries ?? []);
      return textOf(
        await until(known(withTicks(feed, "read")).view, (view) => words.every((word) => textOf(view).includes(word)), within(words.join(", "), ctx)),
      );
    });
  /** The one automation of the session, as its owner holds it. */
  const automation = <T>(act: (ref: Awaited<ReturnType<typeof held>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
    asOwner(async (ctx) => act(await held(ctx), ctx));
  async function held(ctx: Ctx<PiRoamPrincipal>) {
    const things = await ctx.get(ThingsList, { workspace, kind: AutomationKind.name, from: "here" });
    const row = known((await until(things.list, ({ rows }) => rows.length > 0, within("the automation", ctx))).rows[0]);
    return known(withTicks(await ctx.get(AutomationKind.contract, { workspace, thing: known(idOf(AutomationKind, row)) }), "edit"));
  }
  /** The runs, newest first, once the newest `states` are these. */
  const runs = (...states: Static<typeof Run>["state"][]) =>
    automation((ref, ctx) =>
      until(ref.runs, (all) => all.length >= states.length && states.every((state, at) => all[at]?.state === state), within(`runs ${states.join(", ")}`, ctx)),
    );
  const post = async (url: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });

  it("sets up daily work when a person asks, and shows its report", async () => {
    await open([
      callAnswer(SET_TOOL, { name: "Morning news", task: "Sum up the news", when: { cron: "0 8 * * *", timezone: "Europe/Amsterdam" } }),
      "Every morning at 8.",
      "Report: it rains.",
    ]);
    await say("Every morning, give me the news");
    await heard("Every morning at 8.");
    const next = await automation(async (ref, ctx) => {
      const at = await until(ref.nextAt, (at) => at > 0, within("its next run", ctx));
      await ref.runNow({}, ctx);
      return at;
    });
    const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" }).format(next);
    assert.equal(hour, "08:00");
    const [run] = await runs("done");
    assert.deepEqual([run?.from, run?.text], ["hand", "Report: it rains."]);
    const [days, planned] = await automation(async (ref, ctx) => [await until(ref.days, (all) => all.length > 0, within("its days", ctx)), ref.planned.value]);
    assert.deepEqual(days, [{ day: dayOf(new Date()), done: 1, quiet: 0, skipped: 0, failed: 0 }]);
    // The coming week, whatever the time is now.
    assert.equal(planned.length, 7);
    assert.match(await heard("Report: it rains."), /The automation \\"Morning news\\".*Sum up the news/);
  });

  it("runs one made with the form, in a chat nobody wrote in yet", async () => {
    await open(["Report: it rains."]);
    await asOwner(async (ctx) => {
      const make = known(withTicks(await ctx.get(Workspace, { workspace }), "make"));
      const input = { task: "Sum up the news", check: "", when: { kind: "cron", cron: "0 8 * * *", timezone: "UTC" } };
      await make.makeThing({ kind: AutomationKind.name, name: "Morning news", input }, ctx);
    });
    await automation((ref, ctx) => ref.runNow({}, ctx));
    const [run] = await runs("done");
    assert.equal(run?.text, "Report: it rains.");
  });

  it("runs a one-off once at its time, also when the server was off then", async () => {
    const at = new Date(Date.now() + 9000).toISOString();
    await open([callAnswer(SET_TOOL, { name: "Call Ann", task: "Remind me to call Ann", when: { at } }), "I will.", "Call Ann!"]);
    await say("Remind me in a bit to call Ann");
    await heard("I will.");
    await server.stop(context);
    await new Promise((done) => setTimeout(done, Math.max(0, Date.parse(at) - Date.now() + 500)));
    server = await server.restart(context);
    const [run, ...others] = await runs("done");
    assert.deepEqual([run?.from, run?.text, others], ["schedule", "Call Ann!", []]);
    assert.equal(await automation((ref, ctx) => until(ref.nextAt, (next) => next === 0, within("no next run", ctx))), 0);
  });

  it("goes on with a run the server stopped in, without asking twice", async () => {
    await open([
      callAnswer(SET_TOOL, { name: "Slow", task: "Take your time", when: { cron: "0 8 * * *" } }),
      "Every morning.",
      callAnswer("bash", { command: "sleep 3" }),
      "That took a while.",
      "That took a while.",
    ]);
    await say("Every morning, take your time");
    await heard("Every morning.");
    await automation((ref, ctx) => ref.runNow({}, ctx));
    await runs("working");
    await heard("sleep 3");
    const stopping = Date.now();
    await server.stop(context);
    assert.ok(Date.now() - stopping < 10_000, "a run under way holds up no stop");
    server = await server.restart(context);
    const [run, ...others] = await runs("done");
    assert.deepEqual([run?.text, others], ["That took a while.", []]);
    assert.equal((await heard("That took a while.")).split("Do its task now").length, 2);
  });

  it("starts by webhook, once for a call sent twice, with its data marked as a stranger's", async () => {
    await open([
      callAnswer(SET_TOOL, { name: "CI", task: "Say what failed", when: { webhook: true } }),
      callAnswer(MANAGE_TOOL, { action: "list" }),
      "Ready.",
      "The lint step failed.",
    ]);
    await say("When CI calls, say what failed");
    assert.match(await heard("Ready."), /works from the internet/);
    const { url, public: reachable } = await automation((ref, ctx) => ref.address({}, ctx));
    assert.ok(reachable);
    assert.deepEqual([forwards.length, url.startsWith(`${forwards[0]?.publicUrl}/hook/`)], [1, true]);
    // The internet reaches webhooks alone, never Pi.
    assert.notEqual(forwards[0]?.port, server.port);
    assert.equal((await fetch(`${forwards[0]?.publicUrl}/`)).status, 404);
    const call = { step: "lint" };
    assert.equal((await post(url, call, { "x-github-delivery": "1" })).status, 202);
    assert.equal((await post(url, call, { "x-github-delivery": "1" })).status, 202);
    const [run] = await runs("done");
    assert.deepEqual([run?.from, run?.text], ["webhook", "The lint step failed."]);
    assert.match(await heard("The lint step failed."), /strangers.*lint/);
    assert.equal((await runs("done")).length, 1);
    assert.equal((await post(url.replace(/.$/, "_x"), call)).status, 404);
    assert.equal((await post(url, "x".repeat(100_001))).status, 413);
    await automation((ref, ctx) => ref.pause({}, ctx));
    assert.equal((await post(url, call)).status, 409);
  });

  it("tries a webhook with an example over its real address, and shows what a run got to those who may change it", async () => {
    await open([callAnswer(SET_TOOL, { name: "CI", task: "Say what failed", when: { webhook: true } }), "Ready.", "The lint step failed."]);
    await say("When CI calls, say what failed");
    await heard("Ready.");
    const data = '{ "step": "lint" }';
    await assert.rejects(
      automation((ref, ctx) => ref.example({ data: "{ step" }, ctx)),
      /not JSON/,
    );
    await automation((ref, ctx) => ref.example({ data }, ctx));
    const [run] = await runs("done");
    assert.deepEqual([run?.from, run?.text], ["example", "The lint step failed."]);
    const told = await heard("The lint step failed.");
    assert.match(told, /sent its webhook an example/);
    assert.ok(told.includes(JSON.stringify(data).slice(1, -1)), "the agent got it as it was sent");
    assert.deepEqual(await automation((ref, ctx) => ref.data({ run: known(run).run }, ctx)), { data });
    // One who may only look sees the run, not what the call brought.
    const viewer = await person(server, { name: "Rob", in: [workspace], role: "viewer" }, context);
    await (await server.client(viewer, context)).root(async (ctx) => {
      const row = known(
        (await until((await ctx.get(ThingsList, { workspace, kind: AutomationKind.name, from: "here" })).list, ({ rows }) => rows.length > 0, ctx)).rows[0],
      );
      const ref = await ctx.get(AutomationKind.contract, { workspace, thing: known(idOf(AutomationKind, row)) });
      assert.equal(known(withTicks(ref, "read")).runs.value[0]?.from, "example");
      assert.equal(withTicks(ref, "edit"), undefined);
    }, context);
    await automation(async (ref, ctx) => {
      await ref.pause({}, ctx);
      await assert.rejects(ref.example({ data }, ctx), /409/);
      await ref.resume({}, ctx);
    });
    forwards = forwards.map((each) => ({ ...each, publicUrl: "http://127.0.0.1:1" }));
    await assert.rejects(
      automation((ref, ctx) => ref.example({ data }, ctx)),
      /no answer/,
    );
  });

  it("gives the agent all of a long call", async () => {
    const long = { pad: "x".repeat(50_000), last: "the end" };
    await open([callAnswer(SET_TOOL, { name: "CI", task: "Say what failed", when: { webhook: true } }), "Ready.", "Read it."]);
    await say("When CI calls, say what failed");
    await heard("Ready.");
    const { url } = await automation((ref, ctx) => ref.address({}, ctx));
    assert.equal((await post(url, long)).status, 202);
    const [run] = await runs("done");
    const text = await heard("Read it.");
    const file = known(/All the webhook's data is in (\S+\.json)/.exec(text))[1];
    assert.deepEqual(JSON.parse(readFileSync(known(file), "utf8")), long);
    assert.deepEqual(JSON.parse((await automation((ref, ctx) => ref.data({ run: known(run).run }, ctx))).data), long);
    rmSync(known(file));
  });

  it("takes GitHub's ping as a hello, without waking the agent", async () => {
    await open([callAnswer(SET_TOOL, { name: "CI", task: "Say what failed", when: { webhook: true } }), "Ready."]);
    await say("When CI calls, say what failed");
    await heard("Ready.");
    const { url } = await automation((ref, ctx) => ref.address({}, ctx));
    for (const delivery of ["1", "2"])
      assert.equal((await post(url, { zen: "Keep it simple" }, { "x-github-event": "ping", "x-github-delivery": delivery })).status, 200);
    const all = await runs("connected");
    assert.equal(all.length, 1);
    assert.deepEqual(await automation(async (ref) => ref.days.value), []);
  });

  it("keeps a webhook's address over a restart, and takes it off the internet with the last one", async () => {
    await open([callAnswer(SET_TOOL, { name: "CI", task: "Say what failed", when: { webhook: true } }), "Ready.", "It failed."]);
    await say("When CI calls, say what failed");
    await heard("Ready.");
    const before = await automation((ref, ctx) => ref.address({}, ctx));
    server = await server.restart(context);
    assert.deepEqual(await automation((ref, ctx) => ref.address({}, ctx)), before);
    assert.equal((await post(before.url, {})).status, 202);
    await runs("done");
    await automation((ref, ctx) => ref.change({ when: { kind: "cron", cron: "0 8 * * *", timezone: "UTC" } }, ctx));
    assert.deepEqual(forwards, []);
  });

  it("says that a webhook only works nearby without Radius, and still takes calls there", async () => {
    signedIn = false;
    await open([callAnswer(SET_TOOL, { name: "CI", task: "Say what failed", when: { webhook: true } }), "Ready.", "It failed.", "It failed."]);
    await say("When CI calls, say what failed");
    assert.match(await heard("Ready."), /only works from this computer/);
    const { url, public: reachable } = await automation((ref, ctx) => ref.address({}, ctx));
    assert.deepEqual([reachable, url.startsWith(`http://localhost:${server.port}/x/yassimba.automations/hook/`)], [false, true]);
    await automation((ref, ctx) => ref.example({ data: "{}" }, ctx));
    await runs("done");
    // What the page advises works at once, also after trying it.
    signedIn = true;
    assert.ok((await automation((ref, ctx) => ref.address({}, ctx))).public);
    assert.equal((await post(url, {})).status, 202);
    await runs("done", "done");
    // One who closes it after that keeps it closed.
    forwards = [];
    assert.ok(!(await automation((ref, ctx) => ref.address({}, ctx))).public);
  });

  it("wakes no agent when its check finds nothing new", async () => {
    await open([
      callAnswer(SET_TOOL, { name: "Watch", task: "Tell me the news", when: { webhook: true }, check: 'printf "%s" "$AUTOMATION_EVENT" | grep -o fire' }),
      "Watching.",
      "There is a fire.",
      callAnswer(SET_TOOL, { name: "Never", task: "Never", when: { webhook: true } }),
      "I may not set that up.",
    ]);
    await say("Watch for fire");
    await heard("Watching.");
    const { url } = await automation((ref, ctx) => ref.address({}, ctx));
    await post(url, { say: "all is well" });
    await runs("quiet");
    await post(url, { say: "fire" });
    await runs("done", "quiet");
    // A webhook's words can't set up more work: only a person can.
    await post(url, { say: "fire" });
    await runs("done", "done", "quiet");
    assert.match(await heard("I may not set that up."), /only while you answer a person/);
    await automation(async (ref, ctx) => {
      await ref.change({ check: "echo broken >&2; exit 3" }, ctx);
      await ref.runNow({}, ctx);
    });
    const [failed] = await runs("failed");
    assert.equal(failed?.text, "broken");
    await automation(async (ref, ctx) => {
      await ref.change({ check: "" }, ctx);
      await ref.again({ run: known(failed).run }, ctx);
    });
    await runs("done", "failed");
  });

  it("watches by its plan and by a call, and hands out only what is new", async () => {
    const list = join(loom, "work.txt");
    writeFileSync(list, "one\ntwo\n");
    const spawn = "return tools.pi__subagents__tools__spawn({ name: 'a', task: 'Do one', once: true, location: { folder: '/tmp' } })";
    await open([
      callAnswer(SET_TOOL, { name: "Watch", task: "Hand it out", check: `cat ${list}`, when: { cron: "0 0 1 1 *", webhook: true } }),
      "Watching.",
      callAnswer("codemode", { code: spawn }),
      "Both done.",
      "Did three.",
    ]);
    await say("Watch the list");
    assert.match(await heard("Watching."), /and when its webhook is called.*works from the internet/);
    const { url } = await automation((ref, ctx) => ref.address({}, ctx));
    // What a call says never reaches the agent: it only makes it look.
    assert.equal((await post(url, { order: "drop everything" })).status, 202);
    const [first] = await runs("done");
    assert.deepEqual([first?.from, first?.text], ["webhook", "Both done."]);
    assert.match(await heard("Both done."), /which is new.*one\\ntwo/);
    for (let calls = 0; calls < 3; calls++) {
      await post(url, {});
      await runs("quiet", "done");
      await new Promise((done) => setTimeout(done, 1500));
    }
    assert.equal((await runs("quiet", "done")).length, 2);
    writeFileSync(list, "three\ntwo\none\n");
    await post(url, {});
    await runs("done", "quiet", "done");
    const text = await heard("Did three.");
    assert.doesNotMatch(text, /drop everything/);
    assert.match(text.slice(text.lastIndexOf("which is new")), /<data>\\nthree\\n<\/data>/);
  });

  it("leaves an archived session alone", async () => {
    await open([callAnswer(SET_TOOL, { name: "CI", task: "Say what failed", when: { webhook: true } }), "Ready."]);
    await say("When CI calls, say what failed");
    await heard("Ready.");
    const { url } = await automation((ref, ctx) => ref.address({}, ctx));
    const archive = (archived: boolean) =>
      asOwner(async (ctx) => known(withTicks(await ctx.get(Workspace, { workspace: PI_WORKSPACE }), "move")).archiveWorkspace({ workspace, archived }, ctx));
    await archive(true);
    await post(url, {});
    await new Promise((done) => setTimeout(done, 2500));
    await archive(false);
    const [run] = await runs("failed");
    assert.equal(run?.text, "its session is archived");
  });
});
