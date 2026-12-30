// A tagged session in the composer's `@` list, in a real page, and what the agent gets of it.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, sessionOf, type ThingId, ThingsList, until } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  DESKTOP,
  ids,
  type OpenedPage,
  openPage,
  owner,
  type PagePerson,
  person,
  TEST_MODEL_PROVIDER,
  testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { SharedSessionMention } from "../../shared-pis/contract.ts";
import type { Tag } from "../inbox.ts";
import { SHARED_SESSION, type TaggedSession, taggedItems, withTag } from "../mention.ts";
import { say, tag } from "./people.ts";

const tagged = (session: string, name: string, by: string, raisedAt: number) =>
  ({ request: session, type: "", raisedAt, session, message: { conversation: "1", entry: 1, text: "hi" }, from: { name, by } }) as unknown as Tag;
const tags = [tagged("a", "Launch", "Anna", 1), tagged("b", "Viewer", "Bjorn", 3), tagged("a", "Launch", "Bjorn", 2)];
const labels = (query: string, own?: string) => taggedItems(tags, query, own as SessionId).map(({ label, hint }) => `${label}: ${hint}`);

it("lists each tagged session once, the newest tag first, without the one you are in", () => {
  assert.deepEqual(labels(""), ["Viewer: Bjorn tagged you", "Launch: Bjorn tagged you"]);
  assert.deepEqual(labels("lau"), ["Launch: Bjorn tagged you"]);
  assert.deepEqual(labels("", "b"), ["Launch: Bjorn tagged you"]);
  assert.deepEqual(labels("zzz"), []);
});

it("keeps a person above the sessions they tagged you in when you type their name", () => {
  const [item] = taggedItems(tags, "bjorn");
  assert.ok(item && item.score < 1);
  assert.ok((taggedItems(tags, "viewer")[0]?.score ?? 0) > 101);
});

it("reads a session on another Pi as Shared sessions does", () => assert.equal(SHARED_SESSION, SharedSessionMention.name));

it("gives an agent the message, also when it may not open the session", () => {
  const subject = { session: "a", conversation: "1", entry: 7, by: "Anna", text: "check the date" } as unknown as TaggedSession;
  const words = (there: Parameters<typeof withTag>[1]) => JSON.stringify(withTag(subject, there));
  const open = words({ kind: "expanded", attributes: [], content: [{ type: "text", text: "Session Launch." }] });
  assert.match(open, /Session Launch\..*Anna asked for attention there, in entry 7 of conversation 1:.*check the date/);
  assert.match(words({ kind: "unavailable", reason: "no role" }), /check the date.*The session itself was not read: no role\./);
});

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const plugin = mkdtempSync(join(tmpdir(), "loom-tags-pick-"));
cpSync(resolve(import.meta.dirname, ".."), plugin, { recursive: true });

const node = Number(process.versions.node.split(".")[0]);
describe("a tagged session in the @ list", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  let anna: PagePerson;
  let launch: SessionId;
  let work: SessionId;

  before(async () => {
    page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
    await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const workspace = await things.pi({}, ctx);
      const provider = await testModelProvider(page.server, { workspace, by: page.as, script: ["On it."] }, context);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
      const make = async (name: string) => sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name, input, by }, ctx)).workspace);
      launch = await make("Launch");
      work = await make("Work");
    }, context);
    anna = await person(page.server, { name: "Anna", in: [launch], role: "participant" }, context);
    await page.open("/-/?app=pi.coding.app");
    const row = `document.querySelector('[data-coding-row="${work}"]')`;
    await page.browser.wait(row);
    await evaluate(`${row}.click()`);
  });

  after(async () => {
    await page?.close(context);
    rmSync(plugin, { recursive: true, force: true });
  });

  const evaluate = async <T>(expression: string) => {
    const { result } = (await page.browser.call("Runtime.evaluate", { expression, returnByValue: true })) as { result: { value: T } };
    return result.value;
  };
  const enter = async () => {
    for (const type of ["keyDown", "keyUp"])
      await page.browser.call("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  };

  /** All the model has been sent and has said in `session`. */
  const read = async (session: SessionId) =>
    (await page.server.client(page.as, context)).root(async (ctx) => {
      const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
      const [row] = (await until(things.list, (list) => list.rows.length > 0, ctx)).rows;
      const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row) as ThingId });
      const conversation = (await until(agent.main, (key) => key !== null, ctx)) as ConversationKey;
      const feed = await ctx.get(AgentConversation, { session, conversation });
      const entries = await feed.entries?.({ order: "ascending", limit: 50 }, ctx);
      return JSON.stringify(entries?.items);
    }, context);

  it("stands first in yellow, and gives the agent its session and message", async () => {
    await say(page.server, launch, anna, "people", [tag(page.as.person, "Yassin"), " can you check the date?"]);
    const field = `document.querySelector('[data-coding-session] [contenteditable="true"]')`;
    await page.browser.wait(field);
    await evaluate(`${field}.focus()`);
    await page.browser.call("Input.insertText", { text: "@" });
    const first = "document.querySelector('[data-suggestion]')";
    await page.browser.wait(`${first}?.innerText.includes('Anna tagged you')`);
    assert.match(await evaluate(`${first}.innerText`), /^Launch/);
    const fill = (row: string) => evaluate<string>(`getComputedStyle(${row}).backgroundColor`);
    assert.notEqual(await fill(first), await fill("[...document.querySelectorAll('[data-suggestion]')].at(-1)"));
    // The list fades in.
    await page.browser.wait(`getComputedStyle(${first}.closest("[data-suggestions]")).opacity === "1"`);
    if (process.env.SHOT) {
      const { data } = (await page.browser.call("Page.captureScreenshot", {})) as { data: string };
      (await import("node:fs")).writeFileSync(process.env.SHOT, Buffer.from(data, "base64"));
    }
    await enter();
    await page.browser.wait(`${field}.innerText.includes('Launch')`);
    await page.browser.call("Input.insertText", { text: "pick this up" });
    await enter();
    await page.browser.wait("document.querySelector('[data-coding-session]').innerText.includes('On it.')");
    // The page gets an expansion's size, not its words. The agent has no role in Launch, so it gets the message alone.
    assert.match(await read(work), /"type":"yassimba\.person-tags\.tagged-session".*"outcome":"expanded","blocks":3/);
    assert.deepEqual(page.server.errors, []);
  });
});
