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
const PLUGINS = ["person-tags", "annotate-anything"].map((name) => `extensions/${name}`);
const node = Number(process.versions.node.split(".")[0]);

describe("a comment", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  // Test a copy, because Pi Roam can't build a plugin from a folder that holds Pi Roam itself, here in node_modules.
  const loom = mkdtempSync(join(tmpdir(), "annotate-page-"));
  let page: OpenedPage;
  let session: SessionId;
  let anna: PagePerson;
  const ANSWER = '[data-transcript-answer="final"]';
  const buttonAt = (message: string) => `${message} [data-annotate-whole]`;
  const FIELD = "[data-annotate-panel] [contenteditable]";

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

  const SAVE = "[data-annotate-save]";
  const open = async (at: string) => {
    await page.browser.wait(`document.querySelector('${buttonAt(at)}')`);
    await page.browser.evaluate(`[...document.querySelectorAll('${buttonAt(at)}')].at(-1).click()`);
    await page.browser.wait(`document.querySelector('${FIELD}') === document.activeElement`);
  };
  const button = (text: string) => page.browser.wait(`document.querySelector("${SAVE}")?.textContent === "${text}"`);
  const closed = () => page.browser.wait(`!document.querySelector("[data-annotate-panel]")`);
  const quote = () => page.browser.evaluate(`document.querySelector("[data-annotate-panel] blockquote").textContent`);
  const tagAnna = async () => {
    await page.browser.type(FIELD, "@Ann");
    await page.browser.wait(`[...document.querySelectorAll("[data-suggestion]")].some((it) => it.textContent.includes("Anna"))`);
    await page.browser.click("[data-suggestion]");
  };
  const answers = () => page.browser.evaluate(`document.querySelectorAll('[data-transcript-answer]').length`);

  it("goes to the person it tags, and not to Pi", async () => {
    const { browser, server } = page;
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await browser.wait(`document.querySelectorAll("[data-annotate-whole]").length === 2`);
    assert.equal(await browser.evaluate(`document.querySelectorAll("[data-transcript-quote]").length`), 0);
    await open(ANSWER);
    await button("Add");
    await tagAnna();
    await button("Send to Anna");
    await browser.type(FIELD, "what do you think?");
    await browser.enter();
    await closed();
    await browser.wait(`document.querySelector("[data-transcript-quoted]")?.textContent === "Pi: Ship it on Friday."`);
    const [item] = await inbox(server, anna, 1);
    assert.equal(item?.description, "@Anna what do you think?");
    assert.equal(await answers(), 1);
    assert.deepEqual(server.errors, []);
    assert.deepEqual(browser.errors, []);
  });

  it("waits in the message box when it tags nobody, and can then still go to someone", async () => {
    const { browser, server } = page;
    await open(ANSWER);
    await browser.type(FIELD, "Shorter");
    await browser.enter();
    await closed();
    await browser.wait(`document.querySelector("[data-composer-field] [data-annotate-chip]")?.textContent.includes("Shorter")`);
    await browser.click("[data-composer-field] [data-annotate-chip]");
    await browser.wait(`document.querySelector('${FIELD}')?.textContent.includes("Shorter")`);
    await browser.type(FIELD, " or not ");
    await tagAnna();
    await button("Send to Anna");
    await browser.click(SAVE);
    await closed();
    await browser.wait(`!document.querySelector("[data-composer-field] [data-annotate-chip]")`);
    assert.equal((await inbox(server, anna, 2)).length, 2);
    assert.equal(await answers(), 1);
    assert.deepEqual(browser.errors, []);
  });

  it("can be empty for Pi", async () => {
    const { browser } = page;
    await open(ANSWER);
    await browser.enter();
    await closed();
    await browser.wait(`document.querySelector("[data-composer-field] [data-annotate-chip]")`);
    await browser.click("[data-composer-field] [data-annotate-chip]");
    await browser.wait(`document.querySelector("[data-annotate-remove]")`);
    await browser.click("[data-annotate-remove]");
    await closed();
    await browser.wait(`!document.querySelector("[data-composer-field] [data-annotate-chip]")`);
  });

  it("sends nothing to a person by a press beside it", async () => {
    const { browser, server } = page;
    await open(ANSWER);
    await tagAnna();
    await button("Send to Anna");
    await browser.evaluate(`document.querySelector("[data-transcript-answer]").click()`);
    await browser.wait(`document.querySelector("[data-annotate-cancel]")?.textContent === "Discard"`);
    await browser.click("[data-annotate-cancel]");
    await closed();
    assert.equal((await inbox(server, anna, 2)).length, 2);
  });

  it("says first that a name typed at the end is a person", async () => {
    const { browser, server } = page;
    await open(ANSWER);
    await browser.type(FIELD, "ask @Anna");
    await browser.wait(`document.querySelector("[data-suggestion]")`);
    await button("Add");
    await browser.click(SAVE);
    await button("Send to Anna");
    assert.equal((await inbox(server, anna, 2)).length, 2);
    await browser.click(SAVE);
    await closed();
    assert.equal((await inbox(server, anna, 3)).length, 3);
  });

  it("goes to Pi too when it tags Pi as well", async () => {
    const { browser } = page;
    await open(ANSWER);
    await tagAnna();
    await browser.type(FIELD, "right? ");
    await browser.type(FIELD, "@Pi");
    await browser.wait(`document.querySelector("[data-suggestion]")`);
    await browser.enter();
    await button("Send to Anna and Pi");
    await browser.click(SAVE);
    await closed();
    await browser.wait(`document.querySelectorAll('[data-transcript-answer="final"]').length === 2`);
  });

  it("can ask someone about a few words", async () => {
    const { browser } = page;
    await browser.evaluate(`(() => {
      const nodes = document.createTreeWalker(document.querySelector('${ANSWER} [data-transcript-markdown]'), NodeFilter.SHOW_TEXT);
      while (!nodes.nextNode().data.includes("Friday"));
      const at = nodes.currentNode.data.indexOf("Friday");
      getSelection().setBaseAndExtent(nodes.currentNode, at, nodes.currentNode, at + 6);
    })()`);
    await browser.wait(`document.querySelector("[data-annotate]")`);
    await browser.click("[data-annotate] button");
    await browser.wait(`document.querySelector('${FIELD}') === document.activeElement`);
    await tagAnna();
    await button("Send to Anna");
    await browser.click(SAVE);
    await closed();
    await browser.wait(`[...document.querySelectorAll("[data-transcript-quoted]")].at(-1).textContent === "Pi: Friday"`);
  });

  it("quotes someone's message without what that message quotes", async () => {
    const { server, browser } = page;
    await say(server, session, anna, "people", ["> Pi: Ship it on Friday.\n\nFine by me"]);
    await browser.wait(`document.querySelectorAll('${buttonAt('[data-transcript-user="person"]')}').length === 2`);
    await open('[data-transcript-user="person"]');
    await tagAnna();
    await button("Send to Anna");
    await browser.click(SAVE);
    await closed();
    await browser.wait(`[...document.querySelectorAll("[data-transcript-quoted]")].at(-1).textContent === "Anna: Fine by me"`);
    assert.deepEqual(browser.errors, []);
  });
});
