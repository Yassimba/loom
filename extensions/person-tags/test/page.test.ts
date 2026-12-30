import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonValue, type Preference, sessionOf } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, type OpenedPage, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { FOREVER, Level, Muted } from "../notifications/choices.ts";
import type { PushAddress } from "../notifications/contract.ts";
import { OPEN_MESSAGE, WORKER_PATH, WORKER_SCOPE } from "../notifications/worker-path.ts";
import { standInForPushService } from "./push-service.ts";

const standIn = ({ endpoint, p256dh, auth }: PushAddress) => `(() => {
  const bytes = (text) => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  let kept = null;
  PushManager.prototype.getSubscription = async () => kept;
  PushManager.prototype.subscribe = async ({ applicationServerKey }) => (kept = {
    options: { applicationServerKey: bytes(applicationServerKey).buffer },
    toJSON: () => (${JSON.stringify({ endpoint, keys: { p256dh, auth } })}),
    unsubscribe: async () => { kept = null; return true; },
  });
  let permission = "default";
  Object.defineProperty(Notification, "permission", { get: () => permission });
  Notification.requestPermission = async () => { window.asked = true; return (permission = "granted"); };
})();`;

const node = Number(process.versions.node.split(".")[0]);
describe("the settings", { skip: node < 26 && "Roam needs Node 26" }, () => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const plugin = mkdtempSync(join(tmpdir(), "loom-inbox-page-"));
  cpSync(resolve(import.meta.dirname, ".."), plugin, { recursive: true });
  const service = standInForPushService();
  const browser = service.browser("page");
  let page: OpenedPage;

  before(async () => {
    page = await openPage({ plugins: [plugin], as: owner, viewport: DESKTOP, serviceWorker: "it shows the notifications" }, context);
  });
  after(async () => {
    await page?.close(context);
    service.restore();
    rmSync(plugin, { recursive: true, force: true });
  });

  it("turn this browser on, test it, and turn it off", async () => {
    const evaluate = async (expression: string) => {
      const { result } = (await page.browser.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true })) as {
        result: { value: unknown };
      };
      return result.value;
    };
    const [computer, toggle] = [0, 1].map((at) => `document.querySelectorAll('[role="switch"]')[${at}]`);
    const isOn = `${toggle}.getAttribute("aria-checked") === "true"`;
    const button = `[...document.querySelectorAll("button")].find((each) => each.textContent.includes("Send a test"))`;

    await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: standIn(browser.address) });
    await page.open("/?modal=pi.chrome.me/inbox-notifications");
    await page.browser.wait(`${toggle} && !${toggle}.disabled`);
    assert.equal(await evaluate("window.asked"), undefined);

    await evaluate(`${computer}.click()`);
    await page.browser.wait(`${computer}.getAttribute("aria-checked") === "false"`);
    assert.equal(await evaluate(isOn), false);

    await evaluate(`${toggle}.click()`);
    await page.browser.wait(`${button} && !${button}.disabled && ${isOn}`);
    const script = `navigator.serviceWorker.getRegistration(${JSON.stringify(WORKER_SCOPE)}).then((one) => new URL(one.active.scriptURL).pathname)`;
    assert.equal(await evaluate(script), WORKER_PATH);

    await evaluate(`${button}.click()`);
    while (browser.shown().length === 0) await new Promise((done) => setTimeout(done, 20));
    assert.equal(browser.shown()[0]?.body, "Notifications work on this device.");

    const tapped = `{ type: ${JSON.stringify(OPEN_MESSAGE)}, url: location.origin + "/-/~inbox?app=pi.coding.app" }`;
    await page.browser.wait(`!${button}.disabled`);
    await evaluate(`${toggle}.click()`);
    await page.browser.wait(`!(${isOn})`);
    await evaluate(`navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: ${tapped} }))`);
    await page.browser.wait(`location.pathname.endsWith("/~inbox")`);
    assert.deepEqual(page.server.errors, []);
    assert.deepEqual(page.browser.errors, []);
  });

  const press = (expression: string) => page.browser.call("Runtime.evaluate", { expression: `${expression}.click()`, userGesture: true });
  const key = async (key: string, code: string, windowsVirtualKeyCode: number, modifiers = 0) => {
    for (const type of ["keyDown", "keyUp"]) await page.browser.call("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode, modifiers });
  };
  const option = (title: string) => `[...document.querySelectorAll('[role="option"]')].find((each) => each.textContent.includes(${JSON.stringify(title)}))`;
  const command = async (...choices: [typed: string, title: string][]) => {
    await key("k", "KeyK", 75, process.platform === "darwin" ? 4 : 2);
    for (const [typed, title] of choices) {
      const choice = option(title);
      await page.browser.wait(`document.querySelector('[role="dialog"] input')`);
      await page.browser.call("Input.insertText", { text: typed });
      await page.browser.wait(choice);
      await press(choice);
    }
  };
  const labelled = (label: string) => `document.querySelector(${JSON.stringify(`button[aria-label=${JSON.stringify(label)}]`)})`;
  const bell = (label = "Notify me when it's done") => labelled(label);
  const isLit = (lit: boolean) => `${bell()}?.getAttribute("aria-pressed") === "${lit}"`;
  const make = (name: string) =>
    page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const workspace = await things.pi({}, ctx);
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name, input: {}, by }, ctx)).workspace);
    }, context);

  const choose = <T extends JsonValue>({ name, version }: Preference<T>, value: T) =>
    page.server.host.root(async (ctx) => (await ctx.get(MyPreferences, { key: name })).set({ version, value }, ctx), context, {
      principal: { kind: "person", person: page.as.person, name: "" },
    });

  it("don't promise a notification while nothing can show one", async () => {
    await choose(Level, "all");
    await page.open(`/at/w/${await make("Promise")}?app=pi.coding.app`);
    await page.browser.wait(isLit(false));
    await choose(Level, "needed");
  });

  it("light the bell for one answer, and turn this device on at its first press", async () => {
    await page.open(`/at/w/${await make("First")}?app=pi.coding.app`);
    await page.browser.wait(isLit(false));
    await press(bell());
    await page.browser.wait(isLit(true));
    await press(bell());
    await page.browser.wait(isLit(false));
    await page.open("/?modal=pi.chrome.me/inbox-notifications");
    await page.browser.wait(`document.querySelectorAll('[role="switch"]')[1]?.getAttribute("aria-checked") === "true"`);
  });

  it("mute a chat from the command menu, and unmute it with the bell or in the settings", async () => {
    const session = await make("Fix login");
    const muted = "Muted. Press to unmute this chat";
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await page.browser.wait(isLit(false));
    await command(["mute", "Mute…"], ["", "For 1 hour"]);
    await page.browser.wait(bell(muted));
    await press(bell(muted));
    await page.browser.wait(isLit(false));

    await command(["mute", "Mute…"], ["", "Until I turn it back on"]);
    await page.browser.wait(bell(muted));
    await page.open("/?modal=pi.chrome.me/inbox-notifications");
    const unmute = labelled("Unmute Fix login");
    await page.browser.wait(unmute);
    await press(unmute);
    await page.browser.wait(`!${unmute}`);
  });

  it("unmute a chat in the settings, also when its project is muted", async () => {
    const [project, chat] = await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const shop = await makeWorkspace(
        things,
        Project,
        { workspace: await things.pi({}, ctx), name: "Webshop", input: { folder: tmpdir() }, by } as never,
        ctx,
      );
      const made = await makeWorkspace(things, SessionWorkspace, { workspace: shop.workspace, name: "Checkout", input: {}, by }, ctx);
      return [shop.workspace, made.workspace] as const;
    }, context);
    await choose(Muted, { [project]: FOREVER, [chat]: FOREVER });
    await page.open("/?modal=pi.chrome.me/inbox-notifications");
    const unmute = labelled("Unmute Checkout");
    await page.browser.wait(`${unmute} && !${unmute}.disabled`);
    await press(unmute);
    await page.browser.wait(`!${unmute} && ${labelled("Unmute Webshop")}`);
    await page.open(`/at/w/${chat}?app=pi.coding.app`);
    await page.browser.wait(isLit(false));
    const opacity = (place: string) => `getComputedStyle(document.querySelector('[data-coding-row="${place}"] [data-coding-row-name]')).opacity`;
    await page.browser.wait(`${opacity(project)} === "0.55" && ${opacity(chat)} === "1"`);
    await choose(Muted, { [project]: FOREVER });
    await page.browser.wait(`${opacity(chat)} === "0.55"`);
    await choose(Muted, {});
  });

  it("pause and resume everything, and choose what notifies, from the command menu", async () => {
    const session = await make("Another");
    const paused = "All notifications are paused";
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await page.browser.wait(isLit(false));
    await command(["pause", "Pause notifications…"], ["tomorrow", "Until tomorrow morning"]);
    await page.browser.wait(bell(paused));
    await press(bell(paused));
    await page.browser.wait(option("Resume"));
    await press(option("Resume"));
    await page.browser.wait(isLit(false));
    await command(["notifications", "Notifications…"], ["everything", "Everything"]);
    await page.browser.wait(isLit(true));
    assert.deepEqual(page.browser.errors, []);
  });
});
