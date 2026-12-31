import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import {
  type Ctx,
  BACKGROUND_CONTEXT as context,
  idOf,
  type PiRoamPrincipal,
  type SessionId,
  sessionOf,
  ThingsList,
  until,
  uuidv7,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  DESKTOP,
  ids,
  owner as machineOwner,
  type OpenedPage,
  openPage,
  TEST_MODEL_PROVIDER,
  testHarness,
  testModelProvider,
  within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { Always, Mode } from "../adhd/contract.ts";
import { temporaryHome } from "./home.ts";

const root = resolve(import.meta.dirname, "../../..");
// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const loom = mkdtempSync(join(tmpdir(), "adhd-"));
for (const path of ["extensions/loom", "skills/i-have-adhd", "agents", "hosts"]) cpSync(join(root, path), join(loom, path), { recursive: true });
writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", chord: { plugins: ["extensions/loom"] } }));

const node = Number(process.versions.node.split(".")[0]);
describe("ADHD mode in Pi Roam", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  const { remove } = temporaryHome();
  before(async () => {
    page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: machineOwner, viewport: DESKTOP }, context);
  });
  after(async () => {
    await page?.close(context);
    remove();
    rmSync(loom, { recursive: true, force: true });
  });

  const asOwner = async <T>(run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => (await page.server.client(page.as, context)).root(run, context);
  const set = (session: SessionId | "", on: boolean) => asOwner(async (ctx) => (await ctx.get(Mode, { session })).set({ on }, ctx));
  const always = (on: boolean) => asOwner(async (ctx) => (await ctx.get(MyPreferences, { key: Always.name })).set({ version: Always.version, value: on }, ctx));

  async function newChat() {
    const by = { kind: "person", person: page.as.person } as const;
    const workspace = await page.server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
    const provider = await testModelProvider(page.server, { workspace, by: page.as, script: ["Done."] }, context);
    const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
    return page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name: "Chat", input: { model }, by }, ctx)).workspace);
    }, context);
  }

  const onAfterFirstMessage = (session: SessionId) =>
    asOwner(async (ctx) => {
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
      const mode = await ctx.get(Mode, { session });
      return until(mode.on, (on) => on !== null, within("ADHD mode", ctx));
    });

  test("gives the agent the skill's rules while it is on, without the frontmatter", async () => {
    const chat = await testHarness(page.server, { plugins: [loom] }, context);
    const rules = async () => {
      chat.respond([fauxAssistantMessage([fauxText("Hi.")])]);
      await chat.ask("Hi", context);
      return chat.sections().get("i-have-adhd");
    };
    assert.equal(await rules(), undefined);
    await set(chat.session, true);
    assert.match((await rules()) ?? "", /^<i-have-adhd>\n# i-have-adhd\n[\s\S]*Lead with the next action/);
    await set(chat.session, false);
    assert.equal(await rules(), undefined);
    await chat.close(context);
  });

  test("is off in a new chat, unless its starter always wants it or chose it for that chat", async () => {
    assert.equal(await onAfterFirstMessage(await newChat()), false);
    await always(true);
    const chat = await newChat();
    assert.equal(await onAfterFirstMessage(chat), true);
    await set("", false);
    assert.equal(await onAfterFirstMessage(await newChat()), false);
    assert.equal(await onAfterFirstMessage(await newChat()), true);
    await always(false);
    await asOwner(async (ctx) => assert.equal(await until((await ctx.get(Mode, { session: chat })).on, () => true, ctx), true));
  });

  test("is a button in the chat and a switch in the settings", async () => {
    const { browser } = page;
    const press = (selector: string) => browser.call("Runtime.evaluate", { expression: `document.querySelector('${selector}').click()` });
    const button = '[aria-label="ADHD mode"]';
    const is = (on: boolean) => browser.wait(`document.querySelector('${button}')?.getAttribute("aria-pressed") === "${on}"`);
    const chat = await newChat();
    await page.open(`/at/w/${chat}?app=pi.coding.app`);
    await is(false);
    await press(button);
    await is(true);
    await set(chat, false);
    await is(false);
    await page.open("/?modal=pi.chrome.me/preferences");
    const row = `[...document.querySelectorAll('[data-preference-group="Answers"] [role="switch"]')][0]`;
    await browser.wait(`${row} && !${row}.matches("[data-disabled], :disabled") && ${row}.closest("section").textContent.includes("ADHD mode in new chats")`);
    await browser.call("Runtime.evaluate", { expression: `${row}.click()` });
    await browser.wait(`${row}.getAttribute("aria-checked") === "true"`);
    assert.equal(await onAfterFirstMessage(await newChat()), true);
    await always(false);
    assert.deepEqual(page.server.errors, []);
    assert.deepEqual(browser.errors, []);
  });

  test("is always on from the command menu, also in the open chat, until that is stopped there", async () => {
    const { browser } = page;
    const pick = async (title: string) => {
      const modifiers = process.platform === "darwin" ? 4 : 2;
      for (const type of ["keyDown", "keyUp"])
        await browser.call("Input.dispatchKeyEvent", { type, key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers });
      await browser.wait(`document.querySelector('[role="dialog"] input')`);
      await browser.call("Input.insertText", { text: "adhd" });
      const option = `[...document.querySelectorAll('[role="option"]')].find((each) => each.textContent.includes(${JSON.stringify(title)}))`;
      await browser.wait(option);
      await browser.call("Runtime.evaluate", { expression: `${option}.click()`, userGesture: true });
      await browser.wait(`!document.querySelector('[role="dialog"] input')`);
    };
    const is = (on: boolean) => browser.wait(`document.querySelector('[aria-label="ADHD mode"]')?.getAttribute("aria-pressed") === "${on}"`);
    const chat = await newChat();
    await set(chat, false);
    await page.open(`/at/w/${chat}?app=pi.coding.app`);
    await is(false);
    await pick("Always use ADHD mode");
    await is(true);
    assert.equal(await onAfterFirstMessage(await newChat()), true);
    await pick("Stop always using ADHD mode");
    await is(true);
    assert.equal(await onAfterFirstMessage(await newChat()), false);
    assert.deepEqual(page.server.errors, []);
    assert.deepEqual(browser.errors, []);
  });
});
