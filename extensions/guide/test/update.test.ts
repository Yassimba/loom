import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, DESKTOP, type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { temporaryHome } from "../../loom/test/home.ts";
import { PutOff } from "../contract.ts";

const root = resolve(import.meta.dirname, "../../..");
const node = Number(process.versions.node.split(".")[0]);
/** Cite also has code in the process of each chat. */
const PLUGINS = ["extensions/guide", "extensions/cite"];
const STRIP = "[data-guide-strip]";

describe("an update of Loom", { skip: node < 26 && "Pi Roam needs Node 26" }, () => {
  // `temporaryHome` lets git find github.com in this folder.
  const { home, remove } = temporaryHome();
  const repository = join(home, "github/Yassimba/loom");
  const github = globalThis.fetch;
  let page: OpenedPage;

  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: repository });
  function release(version: string, change: string) {
    for (const plugin of PLUGINS) {
      const manifest = join(repository, plugin, "plugin.json");
      writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), version }));
    }
    writeFileSync(join(repository, "package.json"), JSON.stringify({ name: "loom", version, type: "module", chord: { plugins: PLUGINS } }));
    writeFileSync(join(repository, "CHANGELOG.md"), `# loom\n\n## ${version}\n\n### Minor Changes\n\n- 0a1b2c3: ${change}\n`);
    git("add", ".");
    git("commit", "-qm", version);
  }

  const says = (selector: string, text: string) =>
    page.browser.wait(`[...document.querySelectorAll(${JSON.stringify(selector)})].some((it) => it.textContent.includes(${JSON.stringify(text)}))`);
  const press = async (name: string) => {
    await says(`${STRIP} button`, name);
    await page.browser.evaluate(`[...document.querySelectorAll("${STRIP} button")].find((it) => it.textContent === ${JSON.stringify(name)}).click()`);
  };
  const openNewChat = async () => {
    await page.open("/?app=pi.coding.app");
    await page.browser.wait(`document.querySelector("[data-composer-field]")`);
  };

  before(async () => {
    mkdirSync(repository, { recursive: true });
    const filter = (path: string) => !/node_modules|\/test$|\.turbo/.test(path);
    for (const plugin of PLUGINS) cpSync(join(root, plugin), join(repository, plugin), { recursive: true, filter });
    git("init", "-q");
    release("1.0.0", "The start");
    globalThis.fetch = async (address, options) => {
      const file = /^https:\/\/raw\.githubusercontent\.com\/Yassimba\/loom\/HEAD\/(.+)$/.exec(String(address))?.[1];
      return file ? new Response(readFileSync(join(repository, file), "utf8")) : github(address, options);
    };
    page = await openPage({ plugins: [TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP, ownServer: "installs a plugin" }, context);
    const { person, name } = page.as;
    const workspace = await page.server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
    const script = [callAnswer("bash", { command: "sleep 6; echo slept" }), "The work is finished."];
    await testModelProvider(page.server, { workspace, by: { kind: "person", person, name }, script }, context);
    const { sources } = (await page.server.host.registry(ServerRuntime, context)).value.plugins;
    const request = sources.request("git:github.com/Yassimba/loom", undefined);
    assert.ok(request.kind !== "refused");
    const staged = await sources.stage(request.request, undefined, context);
    assert.ok(staged.kind === "staged", JSON.stringify(staged));
    const { changes } = await sources.submit([{ kind: "add", staged, turnOn: [] }], context);
    assert.equal(changes[0]?.outcome.kind, "installed", JSON.stringify(changes));
    // The guide looks at GitHub when someone opens a page.
    release("1.1.0", "In Pi Roam, chats have colors.");
  });
  after(async () => {
    globalThis.fetch = github;
    await page?.close(context);
    remove();
  });

  it("first lets someone new get to know Loom", async () => {
    await openNewChat();
    await says(STRIP, "New to Loom?");
    await says("a", "Loom guideUpdate");
    await press("Not now");
    await says(STRIP, "You find it under");
  });

  it("says why it failed", async () => {
    await openNewChat();
    await says(STRIP, "Loom 1.1.0 is out.");
    renameSync(repository, `${repository}-gone`);
    try {
      await press("Update");
      await says(STRIP, "Check your internet connection.");
      await says(`${STRIP} button`, "Try again");
    } finally {
      renameSync(`${repository}-gone`, repository);
    }
  });

  it("is quiet about a version that was put off", async () => {
    await openNewChat();
    await press("Later");
    await page.browser.wait(`!document.querySelector("${STRIP}")`);
    await openNewChat();
    await says("a", "Loom guideUpdate");
    assert.equal(await page.browser.evaluate(`document.querySelector("${STRIP}")`), null);
    const me = await page.server.client(page.as, context);
    await me.root(async (ctx) => (await ctx.get(MyPreferences, { key: PutOff.name })).set({ version: PutOff.version, value: "" }, ctx), context);
  });

  it("is one press away, lets a working agent finish, and shows what is new", async () => {
    const { browser, server } = page;
    await openNewChat();
    await browser.type("[data-composer-field] [contenteditable]", "Work for a while.");
    await browser.enter();
    await says("body", "sleep 6");
    const chat = await browser.evaluate<string>("location.pathname");
    await openNewChat();
    await press("What’s in it");
    await says("li", "Chats have colors.");
    await openNewChat();
    await press("Update");
    await says(STRIP, "Updating to Loom 1.1.0");
    // Nobody goes to this page: the guide opens it.
    await says("h1", "What’s new");
    await browser.wait(`!document.querySelector("${STRIP}")`);
    await says("h1 + p", "Loom 1.1.0");
    await says("button", "Everything in 1.1.0");

    await page.open(chat);
    assert.equal(await browser.evaluate(`document.body.textContent.includes("The work is finished.")`), false, "the agent was already done");
    await says("[data-transcript-answer]", "The work is finished.");
    // Pi reports the update that failed above.
    assert.deepEqual(server.errors.slice(1), []);
  });
});
