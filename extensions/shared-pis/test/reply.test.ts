import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
import { inbox, say } from "../../person-tags/test/people.ts";
import { quoteOf } from "../reply-quote.ts";

it("quotes a message on one line", () => {
  assert.equal(quoteOf("Anna", "Two\n\n> lines"), "> Anna: Two > lines\n\n");
  assert.equal(quoteOf("Pi", "word ".repeat(100)).length, 308);
});

const root = resolve(import.meta.dirname, "../../..");
const PLUGINS = ["shared-pis", "person-tags", "annotate-anything"].map((name) => `extensions/${name}`);
const node = Number(process.versions.node.split(".")[0]);

describe("a reply", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  // Test a copy, because Pi Roam can't build a plugin from a folder that holds Pi Roam itself, here in node_modules.
  const loom = mkdtempSync(join(tmpdir(), "reply-page-"));
  let page: OpenedPage;
  let session: SessionId;
  let anna: PagePerson;
  const ANSWER = '[data-transcript-answer="final"]';
  const buttonAt = (message: string) => `${message} [data-reply]`;
  const FIELD = "[data-reply-panel] [contenteditable]";

  before(async () => {
    for (const path of ["package.json", "hosts", ...PLUGINS]) cpSync(join(root, path), join(loom, path), { recursive: true });
    writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", chord: { plugins: PLUGINS } }));
    page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
    const { server, as } = page;
    session = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const pi = await things.pi({}, ctx);
      const by = { kind: "person", person: as.person } as const;
      const provider = await testModelProvider(server, { workspace: pi, by, script: ["Ship it on Friday.", "Not on Monday."] }, context);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Launch", input, by }, ctx)).workspace);
    }, context);
    anna = await person(server, { name: "Anna", in: [session], role: "participant" }, context);
    await say(server, session, as, "agent", ["When do we ship?"]);
    await say(server, session, anna, "people", ["I can test on Thursday"]);
  });
  after(async () => {
    await page?.close(context);
    rmSync(loom, { recursive: true, force: true });
  });

  it("quotes Pi's answer and tags someone, without asking Pi", async () => {
    const { browser, server } = page;
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await browser.wait(`document.querySelector('${buttonAt(ANSWER)}')`);
    await browser.wait(`document.querySelectorAll("[data-reply]").length === 3`);
    await browser.click(buttonAt(ANSWER));
    await browser.wait(`document.querySelector('${FIELD}') === document.activeElement`);
    await browser.type(FIELD, "@Ann");
    await browser.wait(`[...document.querySelectorAll("[data-suggestion]")].some((it) => it.textContent.includes("Anna"))`);
    await browser.click("[data-suggestion]");
    await browser.type(FIELD, "what do you think?");
    await browser.enter();
    await browser.wait(`!document.querySelector("[data-reply-panel]")`);
    await browser.wait(`document.querySelector("[data-transcript-quoted]")?.textContent === "Pi: Ship it on Friday."`);
    const [item] = await inbox(server, anna, 1);
    assert.equal(item?.description, "@Anna what do you think?");
    assert.equal(await browser.evaluate(`document.querySelectorAll('[data-transcript-answer]').length`), 1);
    assert.deepEqual(server.errors, []);
    assert.deepEqual(browser.errors, []);
  });

  it("quotes only the words of someone's own message", async () => {
    const { browser } = page;
    await browser.evaluate(`[...document.querySelectorAll('[data-transcript-user="own"] [data-reply]')].at(-1).click()`);
    await browser.wait(`document.querySelector("[data-reply-panel] blockquote")`);
    const quote = await browser.evaluate(`document.querySelector("[data-reply-panel] blockquote").textContent`);
    assert.equal(quote, `${page.as.name}: @Anna what do you think?`);
  });

  it("names the person who wrote the message", async () => {
    const { browser } = page;
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await browser.wait(`document.querySelector('${buttonAt('[data-transcript-user="person"]')}')`);
    await browser.evaluate(`document.querySelector('${buttonAt('[data-transcript-user="person"]')}').click()`);
    await browser.wait(`document.querySelector("[data-reply-panel] blockquote")?.textContent === "Anna: I can test on Thursday"`);
  });

  it("turns on chat mode when a message starts with a person, until you turn it off", async () => {
    const { browser } = page;
    const field = "[data-composer-field] [contenteditable]";
    const mode = (now: "on" | "off") => browser.wait(`document.querySelector('[data-composer-chat-mode="${now}"]')`);
    await mode("off");
    await browser.type(field, "ask @anna");
    await mode("off");
    await browser.evaluate(`document.querySelector('${field}').focus(), document.execCommand("selectAll"), document.execCommand("delete")`);
    await browser.type(field, "@anna look");
    await mode("on");
    await browser.click("[data-composer-chat-mode]");
    await mode("off");
    await browser.type(field, " here");
    await mode("off");
    await browser.evaluate(`document.execCommand("selectAll"), document.execCommand("delete")`);
    await browser.type(field, "@Ann");
    await browser.wait(`[...document.querySelectorAll("[data-suggestion]")].some((it) => it.textContent.includes("Anna"))`);
    await mode("off");
    await browser.click("[data-suggestion]");
    await mode("on");
  });

  it("turns chat mode off again when the mention is removed, but not when it was on already or when you send", async () => {
    const { browser } = page;
    const field = "[data-composer-field] [contenteditable]";
    const mode = (now: "on" | "off") => browser.wait(`document.querySelector('[data-composer-chat-mode="${now}"]')`);
    // A real key, because Chrome tells the page nothing of a deletion by a script.
    const clear = async () => {
      await browser.evaluate(`document.querySelector('${field}').focus(), document.execCommand("selectAll")`);
      const key = { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 };
      await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...key });
      await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
    };
    const settled = async (now: "on" | "off") => {
      await new Promise((done) => setTimeout(done, 200));
      await mode(now);
    };
    await clear();
    await settled("off");
    await browser.type(field, "@anna look");
    await mode("on");
    await clear();
    await mode("off");
    await browser.type(field, "@anna look");
    await mode("on");
    await browser.enter();
    await browser.wait(`document.querySelector('${field}').textContent.trim() === ""`);
    await settled("on");
    await browser.type(field, "@anna again");
    await browser.wait(`document.querySelector('${field} [data-mention-type]')`);
    await clear();
    await settled("on");
    await browser.click("[data-composer-chat-mode]");
    await mode("off");
    assert.deepEqual(browser.errors, []);
  });

  it("makes a mention of a typed name in any case, and leaves it as text after Undo", async () => {
    const { browser } = page;
    const field = "[data-composer-field] [contenteditable]";
    const clear = () => browser.evaluate(`document.querySelector('${field}').focus(), document.execCommand("selectAll"), document.execCommand("delete")`);
    const mentions = (labels: string[]) =>
      browser.wait(
        `JSON.stringify([...document.querySelectorAll('${field} [data-mention-type="pi.mentions.party"]')].map((it) => it.textContent)) === '${JSON.stringify(labels)}'`,
      );
    const text = () => browser.evaluate(`document.querySelector('${field}').textContent.replace(/[\\u200b\\ufeff]/g, "").replace(/\\s/g, " ")`);
    const typeEach = async (words: string) => {
      for (const letter of words) await browser.type(field, letter);
    };
    await clear();
    await typeEach("hi @ANNA and @Pi look");
    await mentions(["@Anna", "@pi"]);
    assert.equal(await text(), "hi @Anna person and @pi agent look");
    await clear();
    await browser.type(field, "@anna look");
    await mentions(["@Anna"]);
    await browser.type(field, " here");
    assert.equal(await text(), "@Anna person look here");
    await clear();
    await typeEach("@Anna ok");
    await mentions(["@Anna"]);
    assert.equal(await text(), "@Anna person ok");
    await clear();
    await typeEach("@anna ");
    await typeEach("ok");
    await mentions(["@Anna"]);
    const undo = `document.querySelector('${field}').dispatchEvent(new InputEvent("beforeinput", { inputType: "historyUndo", bubbles: true, cancelable: true }))`;
    for (let left = 5; left > 0 && (await browser.evaluate(`document.querySelectorAll('${field} [data-mention-type]').length`)); left--)
      await browser.evaluate(undo);
    await mentions([]);
    await new Promise((done) => setTimeout(done, 200));
    await mentions([]);
    assert.match(String(await text()), /^@anna/);
    assert.deepEqual(browser.errors, []);
  });
});
