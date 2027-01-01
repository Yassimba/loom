import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, type OpenedPage, openPage, owner, PHONE, person, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { say, tag } from "../../person-tags/test/people.ts";

const root = resolve(import.meta.dirname, "../../..");
const node = Number(process.versions.node.split(".")[0]);
const LONG = "A line of the answer.\n\n".repeat(30);
const PULL = "https://github.com/yassimba/loom/pull/12";

describe("the chat map", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  // Test a copy, because Pi Roam can't build a plugin from a folder that holds Pi Roam itself, here in node_modules.
  const loom = mkdtempSync(join(tmpdir(), "chat-map-"));
  let page: OpenedPage;

  before(async () => {
    const { dependencies } = JSON.parse(readFileSync(join(root, "extensions/loom-theme/package.json"), "utf8"));
    const packages = ["@use-gesture", ...Object.keys(dependencies)].map((name) => `node_modules/${name}`);
    // The theme uses code of Beads and Whiteboard.
    const plugins = ["loom-theme", "beads", "whiteboard"].map((name) => `extensions/${name}`);
    for (const path of ["package.json", "hosts", ...plugins, ...packages]) cpSync(join(root, path), join(loom, path), { recursive: true });
    writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", workspaces: ["extensions/*"], chord: { plugins: ["extensions/loom-theme"] } }));
    page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
    const { server, as } = page;
    const session = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const pi = await things.pi({}, ctx);
      const by = { kind: "person", person: as.person } as const;
      const script = [`${LONG.repeat(10)}See [the pull request](${PULL}).`, `${LONG}Still [open](${PULL}).`, LONG];
      const provider = await testModelProvider(server, { workspace: pi, by, script }, context);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Launch", input, by }, ctx)).workspace);
    }, context);
    for (const text of ["The first question", "The second question", "The third question"]) await say(server, session, as, "agent", [text]);
    await page.open(`/at/w/${session}?app=pi.coding.app`);
  });
  after(async () => {
    await page?.close(context);
    rmSync(loom, { recursive: true, force: true });
  });

  it("marks your messages and each pull request once, and goes to them", async () => {
    const { browser } = page;
    const visible = (text: string) => `(() => {
      const row = [...document.querySelectorAll('[data-transcript-user="own"]')].find((it) => it.textContent.includes("${text}"));
      const top = row?.getBoundingClientRect().top;
      return top > 0 && top < innerHeight / 2;
    })()`;
    await browser.wait(`document.querySelectorAll('[data-chat-map] [data-kind="you"]').length === 3`);
    await browser.wait(`document.querySelectorAll('[data-chat-map] [data-kind="pull"]').length === 1`);
    await browser.wait(`document.querySelector("[data-chat-map] button").style.top !== ""`);
    // As far down the strip as down the chat: the first answer is ten times as long as the last.
    const far = await browser.evaluate<{ strip: number; chat: number }[]>(`(() => {
      const strip = document.querySelector("[data-chat-map]").getBoundingClientRect();
      const chat = document.querySelector("[data-transcript-scroller]").firstElementChild.getBoundingClientRect();
      const part = (it, all) => { const box = it.getBoundingClientRect(); return ((box.top + box.bottom) / 2 - all.top) / all.height; };
      const rows = [...document.querySelectorAll('[data-transcript-user="own"]')];
      return [...document.querySelectorAll('[data-chat-map] [data-kind="you"]')].map((it, at) => ({ strip: part(it, strip), chat: part(rows[at], chat) }));
    })()`);
    for (const { strip, chat } of far) assert.ok(Math.abs(strip - chat) < 0.03, JSON.stringify(far));
    await browser.click('[data-chat-map] [aria-label="The second question"]');
    await browser.wait(visible("The second question"));
    await browser.click('[data-chat-map] [aria-label="The first question"]');
    await browser.wait(visible("The first question"));
    await browser.click('[data-chat-map] [aria-label="#12"]');
    await browser.wait(`(() => {
      const { top } = document.querySelector('[data-transcript-answer] a[href="${PULL}"]').getBoundingClientRect();
      return top > 0 && top < innerHeight / 2;
    })()`);
    assert.deepEqual(browser.errors, []);
    if (process.env.PI_ROAM_SHOTS) await browser.screenshot(join(process.env.PI_ROAM_SHOTS, "chat-map.png"));
  });

  it("scrolls the chat as you drag it", async () => {
    const { browser } = page;
    const { x, y, height } = await browser.box("[data-chat-map]");
    await browser.drag("[data-chat-map] > span", x + 10, y + height);
    const left = `(() => { const it = document.querySelector("[data-transcript-scroller]"); return it.scrollHeight - it.clientHeight - it.scrollTop; })()`;
    await browser.wait(`${left} < 2`);
    await browser.drag("[data-chat-map] > span", x + 10, y);
    await browser.wait(`document.querySelector("[data-transcript-scroller]").scrollTop < 2`);
    // In a long chat, the marks leave hardly any line to press.
    await browser.drag('[data-chat-map] [aria-label="The second question"]', x + 10, y + height);
    await browser.wait(`${left} < 2`);
  });

  it("follows a chat that counts from its end, as in Safari before 27", async () => {
    const { browser } = page;
    const source = `const was = CSS.supports.bind(CSS); CSS.supports = (...of) => !String(of[0]).includes("overflow-anchor") && was(...of);`;
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source });
    await browser.call("Page.reload");
    await browser.wait(`document.querySelector("[data-transcript-scroller][data-reversed]") && document.querySelector("[data-chat-map]")`);
    const strip = `document.querySelector("[data-chat-map]").getBoundingClientRect()`;
    const view = `document.querySelector("[data-chat-map] > span").getBoundingClientRect()`;
    const { x, y } = await browser.box("[data-chat-map]");
    await browser.wait(`${strip}.bottom - ${view}.bottom < 2`);
    await browser.drag("[data-chat-map] > span", x + 10, y);
    await browser.wait(`${view}.top - ${strip}.top < 2`);
    await browser.wait(`document.querySelector('[data-transcript-user="own"]').getBoundingClientRect().top > 0`);
  });

  it("stays where you drag it when a message arrives", async () => {
    const { browser, server, as } = page;
    const session = sessionOf(((await browser.evaluate<string>("location.pathname")).split("/").at(-1) ?? "") as WorkspaceId);
    const { x, y } = await browser.box("[data-chat-map]");
    const mouse = (type: string) => browser.call("Input.dispatchMouseEvent", { type, x: x + 10, y: y + 2, button: "left", buttons: 1, clickCount: 1 });
    await mouse("mouseMoved");
    await mouse("mousePressed");
    // Moves the mouse at the worst moment: the new mark is there, and the browser has not measured the chat again.
    await browser.evaluate(`(() => {
      const strip = document.querySelector("[data-chat-map]");
      const scroller = document.querySelector("[data-transcript-scroller]");
      new MutationObserver((_, changes) => {
        changes.disconnect();
        const before = scroller.scrollTop;
        const move = { bubbles: true, pointerId: 1, pointerType: "mouse", clientX: ${x + 10}, clientY: ${y + 8} };
        strip.dispatchEvent(new PointerEvent("pointermove", move));
        window.jumped = Math.abs(scroller.scrollTop - before);
      }).observe(strip, { childList: true });
    })()`);
    await say(server, session, as, "people", ["One more"]);
    await browser.wait(`window.jumped !== undefined`);
    await mouse("mouseReleased");
    const jumped = await browser.evaluate<number>("window.jumped");
    assert.ok(jumped < 400, `${jumped} px`);
  });

  it("marks who you tag, and more clearly who tags you", async () => {
    const { browser, server, as } = page;
    const session = sessionOf(((await browser.evaluate<string>("location.pathname")).split("/").at(-1) ?? "") as WorkspaceId);
    // Two people with the same name: only a tag of the reader counts.
    const anna = await person(server, { name: "Yassin", in: [session], role: "participant" }, context);
    await say(server, session, as, "people", [tag(anna.person, "Anna"), " can you look?"]);
    await say(server, session, anna, "people", [tag(anna.person, "Yassin"), " is me"]);
    await say(server, session, anna, "people", ["Yes ", tag(as.person, "Yassin"), ", it is fine"]);
    const labels = (kind: string) => `[...document.querySelectorAll('[data-chat-map] [data-kind="${kind}"]')].map((it) => it.getAttribute("aria-label"))`;
    await browser.wait(`document.querySelectorAll('[data-chat-map] [data-kind="tagged"]').length > 0`);
    await browser.wait(`document.querySelectorAll('[data-chat-map] [data-kind="tag"]').length > 0`);
    assert.deepEqual(await browser.evaluate(labels("tagged")), ["Tagged you: Yes @Yassin, it is fine"]);
    assert.deepEqual(await browser.evaluate(labels("tag")), ["You tagged someone: @Anna can you look?"]);
    assert.deepEqual(await browser.evaluate(labels("day")), []);
    await browser.click('[data-chat-map] [data-kind="tagged"]');
    await browser.wait(`(() => {
      const tagged = [...document.querySelectorAll('[data-transcript-user="person"]')].at(-1).getBoundingClientRect();
      return tagged.top > 0 && tagged.bottom < innerHeight;
    })()`);
    if (process.env.PI_ROAM_SHOTS) await browser.screenshot(join(process.env.PI_ROAM_SHOTS, "tags.png"));
  });

  it("marks and reaches messages that Pi has not drawn", async () => {
    const { browser, server, as } = page;
    const session = sessionOf(((await browser.evaluate<string>("location.pathname")).split("/").findLast((part) => part.length === 36) ?? "") as WorkspaceId);
    // Pi draws the newest 30 rows.
    for (let count = 1; count <= 40; count++) await say(server, session, as, "people", [`Note ${count} of forty`]);
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await browser.wait(`document.querySelectorAll('[data-chat-map] [data-kind="you"]').length === 44`);
    const shows = (text: string) => `[...document.querySelectorAll('[data-transcript-user="own"]')].some((it) => it.textContent.includes("${text}"))`;
    const visible = (text: string) => `[...document.querySelectorAll('[data-transcript-user="own"]')].some((it) => {
      const { top } = it.getBoundingClientRect();
      return it.textContent.includes("${text}") && top > 0 && top < innerHeight;
    })`;
    assert.equal(await browser.evaluate(shows("The second question")), false);
    await browser.click('[data-chat-map] [aria-label="The second question"]');
    await browser.wait(visible("The second question"));
    if (process.env.PI_ROAM_SHOTS) await browser.screenshot(join(process.env.PI_ROAM_SHOTS, "far.png"));
    // The same one again, after Pi went back to the newest messages.
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await browser.wait(`document.querySelector("[data-chat-map]") && !${shows("The second question")}`);
    const { x, y } = await browser.box("[data-chat-map]");
    await browser.drag("[data-chat-map] > span", x + 10, y);
    await browser.wait(visible("The first question"));
    assert.deepEqual(browser.errors, []);
  });

  it("shows on a phone while you scroll, for a finger", async () => {
    const { browser } = page;
    await browser.size(PHONE);
    // At the newest messages: at the start of the chat, a swipe down scrolls nothing.
    await page.open((await browser.evaluate<string>("location.pathname")).split("/-/")[0] + "?app=pi.coding.app");
    await browser.wait(`document.querySelectorAll('[data-chat-map] [data-kind="you"]').length === 44`);
    const shown = `getComputedStyle(document.querySelector("[data-chat-map]")).visibility === "visible"`;
    const top = `document.querySelector("[data-transcript-scroller]").scrollTop`;
    const visible = (text: string) => `[...document.querySelectorAll('[data-transcript-user="own"]')].some((it) => {
      const { top } = it.getBoundingClientRect();
      return it.textContent.includes("${text}") && top > 0 && top < innerHeight;
    })`;
    assert.equal(await browser.evaluate(shown), false);
    // A scroll by Pi itself.
    await browser.evaluate(`document.querySelector("[data-transcript-scroller]").scrollTop -= 50`);
    await new Promise((done) => setTimeout(done, 300));
    assert.equal(await browser.evaluate(shown), false);
    await browser.swipe(150, 300, 150, 420);
    await browser.wait(shown);
    // While it shows, the chat beside it still scrolls.
    const before = await browser.evaluate<number>(top);
    await browser.swipe(330, 300, 330, 400);
    await browser.wait(`${top} !== ${before}`);
    const { x, y, width } = await browser.box("[data-chat-map]");
    const at = await browser.evaluate<number>(
      `(() => { const box = document.querySelector('[data-chat-map] [aria-label="Note 5 of forty"]').getBoundingClientRect(); return (box.top + box.bottom) / 2; })()`,
    );
    const touch = (type: string, ...touchPoints: object[]) => browser.call("Input.dispatchTouchEvent", { type, touchPoints });
    // A tap beside the mark, in the room for a finger.
    await touch("touchStart", { x: x + 8, y: at });
    await browser.wait(`document.querySelector("[data-chat-map]").textContent === "Note 5 of forty"`);
    if (process.env.PI_ROAM_SHOTS) await browser.screenshot(join(process.env.PI_ROAM_SHOTS, "phone.png"));
    await touch("touchEnd");
    await browser.wait(visible("Note 5 of forty"));
    await browser.wait(`!(${shown})`);
    await browser.swipe(150, 300, 150, 420);
    await browser.wait(shown);
    await browser.swipe(x + width - 8, at, x + width - 8, y + 1);
    await browser.wait(visible("The first question"));
    await browser.wait(`!(${shown})`);
    assert.deepEqual(browser.errors, []);
  });
});
