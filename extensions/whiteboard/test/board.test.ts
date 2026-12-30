import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Browser, type OpenedPage, openPage, owner, person, TEST_MODEL_PROVIDER, type TestHarness, testHarness } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type BoardId, BoardKind } from "../contract.ts";
import { BoardLive } from "../live.ts";
import { type Element, type Shown, shown } from "../src/elements.ts";
import { BoardStore } from "../store.ts";
import { REPO } from "./copy.ts";

const VIEWPORT = { width: 1280, height: 800, phone: false };
const TOOLS = "tools.yassimba__whiteboard__board__";
const node = Number(process.versions.node.split(".")[0]);
const skip = node < 26 && "Roam's session workers need Node 26";

describe("a whiteboard", { skip }, () => {
  let page: OpenedPage;
  let other: Browser;
  let agent: TestHarness;
  let board: BoardId;
  const shot = (browser: Browser, name: string) => (process.env.SHOTS ? browser.screenshot(join(process.env.SHOTS, `${name}.png`)) : undefined);

  before(async () => {
    page = await openPage({ plugins: [REPO, TEST_MODEL_PROVIDER], as: owner, viewport: VIEWPORT, ownServer: "two browsers and an agent share it" }, context);
    agent = await testHarness(page.server, { plugins: [REPO] }, context);
    const bob = await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const made = await makeThing(
        things,
        BoardKind,
        { workspace: agent.workspace, name: "Plan", input: {}, by: { kind: "person", person: page.as.person } },
        ctx,
      );
      board = made.thing;
      return person(page.server, { name: "Bob", in: [agent.workspace] }, ctx);
    }, context);
    const { token } = await page.server.host.root(
      async (ctx) =>
        (await ctx.get(SignIns, {})).issue(
          { person: bob.person, name: bob.name, provider: "test", subject: bob.person, label: "browser test", kind: "browser" },
          ctx,
        ),
      context,
    );
    other = await Browser.start();
    await other.open(`${page.origin}/_pi-roam/signed-in`);
    await other.size(VIEWPORT);
    await other.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
    const path = `/at/w/${agent.workspace}/t/${board}`;
    await page.open(path);
    await other.open(`${page.origin}${path}`);
    for (const one of [page.browser, other])
      await one.wait(`document.querySelector('[data-whiteboard] canvas') && document.querySelector('[role=toolbar] [aria-label="Sticky note"]')`);
  });
  after(async () => {
    try {
      await other?.close();
      await agent?.close(context);
    } finally {
      await page?.close(context);
    }
  });

  const items = async (): Promise<readonly Shown[]> =>
    page.server.host.root(async (ctx) => {
      const { items } = await (await ctx.get(BoardStore, {})).elements.ofBoard.page({ board }, 1000, ctx);
      return shown(items.map(({ data }) => JSON.parse(data) as Element));
    }, context);
  const until = async <T>(what: string, look: () => Promise<T | undefined | false>): Promise<T> => {
    for (let tries = 0; tries < 80; tries++) {
      const found = await look();
      if (found) return found;
      await new Promise((next) => setTimeout(next, 100));
    }
    throw new Error(`waited for ${what}: ${JSON.stringify(await items())}`);
  };
  const mouse = async (browser: Browser, type: "Pressed" | "Moved" | "Released", x: number, y: number) =>
    browser.call("Input.dispatchMouseEvent", { type: `mouse${type}`, x, y, button: "left", buttons: type === "Released" ? 0 : 1, clickCount: 1 });
  const drag = async (browser: Browser, from: readonly [number, number], to: readonly [number, number]) => {
    await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: from[0], y: from[1] });
    await mouse(browser, "Pressed", ...from);
    for (let step = 1; step <= 8; step++) await mouse(browser, "Moved", from[0] + ((to[0] - from[0]) * step) / 8, from[1] + ((to[1] - from[1]) * step) / 8);
    await mouse(browser, "Released", ...to);
  };
  const pick = (browser: Browser, name: string) => browser.click(`[role=toolbar] [aria-label="${name}"]`);
  const asAgent = async (code: string) => {
    agent.respond([fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }), fauxAssistantMessage([fauxText("Done.")])]);
    assert.equal((await agent.ask("Go on.", context)).status, "done");
    const { text } = agent.results().at(-1)!;
    return JSON.parse(text.slice(text.indexOf("{"))) as Record<string, unknown>;
  };

  it("lets a person put down a note and type in it", async () => {
    await pick(page.browser, "Sticky note");
    await page.browser.click('[aria-label="Note color"] [aria-label="Green"]');
    await drag(page.browser, [600, 300], [600, 300]);
    await page.browser.wait(`document.activeElement?.tagName === "TEXTAREA"`);
    await new Promise((next) => setTimeout(next, 400));
    await page.browser.call("Input.insertText", { text: "Ship it" });
    await shot(page.browser, "typing");
    await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    const note = await until("the note", async () => (await items()).find(({ text }) => text === "Ship it"));
    assert.deepEqual([note.kind, note.color, note.w, note.h], ["note", "green", 200, 200]);
  });

  it("lets the other person move it, with both of them seeing it", async () => {
    const before = (await items())[0]!;
    await drag(other, [560, 240], [760, 340]);
    const moved = await until("the move", async () => (await items()).find(({ id, x }) => id === before.id && x > before.x + 100));
    assert.equal(moved.text, "Ship it");
    await shot(page.browser, "moved-seen-by-first");
    await shot(other, "moved-by-second");
  });

  it("lets the agent draw beside it, and see the board", async () => {
    const made = await asAgent(`
      const board = ${JSON.stringify(board)};
      const { items } = await ${TOOLS}look({ board });
      const note = items[0];
      const drawn = await ${TOOLS}draw({ board, items: [
        { kind: "frame", id: "flow", x: note.x - 60, y: note.y + 260, w: 760, h: 300, text: "How" },
        { kind: "rectangle", id: "test", x: note.x - 20, y: note.y + 320, w: 200, h: 100, text: "Test it", color: "blue" },
        { kind: "diamond", id: "ok", x: note.x + 340, y: note.y + 300, w: 200, h: 140, text: "Works?", color: "orange" },
        { kind: "arrow", from: "test", to: "ok", text: "then" },
        { kind: "arrow", from: "ok", to: note.id, text: "yes", dashed: true },
      ] });
      const look = await ${TOOLS}look({ board, picture: true });
      return { drawn: drawn.ids.length, picture: look.picture?.mimeType ?? null };`);
    assert.equal(made.drawn, 5);
    assert.equal(made.picture, "image/jpeg", "a page that has the board open draws it");
    if (process.env.SHOTS) {
      const region = { x: 200, y: 100, width: 1000, height: 800 };
      const live = { workspace: agent.workspace, board };
      const data = await page.server.host.root(async (ctx) => (await ctx.get(BoardLive, live)).picture({ region }, ctx), context);
      writeFileSync(join(process.env.SHOTS, "agent-sees.jpg"), Buffer.from(data!, "base64"));
    }
    await new Promise((next) => setTimeout(next, 500));
    await shot(page.browser, "agent-drew");
    const all = await items();
    assert.equal(all.find(({ id }) => id === "test")?.frame, "flow");
    assert.equal(all.filter(({ kind }) => kind === "arrow").length, 2);
  });

  it("tells the agent what a person looks at and has selected", async () => {
    const seen = async () => {
      const { people } = (await asAgent(`const { people } = await ${TOOLS}look({ board: ${JSON.stringify(board)} }); return { people };`)) as {
        people: { name: string; screen: { x: number; y: number; w: number; h: number }; selected: string[] }[];
      };
      return people;
    };
    const before = (await seen()).find(({ name }) => name === "Bob")!;
    assert.ok(before.screen.w > 0);
    for (const deltaX of [600, -600]) {
      await other.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: 600, y: 600, deltaX, deltaY: 0 });
      await new Promise((next) => setTimeout(next, 500));
      const [first, ...rest] = await seen();
      assert.equal(first!.name, "Bob", "who moved last comes first");
      assert.equal(rest.length, 1);
      assert.equal(Math.round((first!.screen.x - before.screen.x) / 100) > 0, deltaX > 0);
    }
    const note = (await items()).find(({ kind }) => kind === "note")!;
    assert.ok((await seen()).some(({ selected }) => selected.includes(note.id)));
  });

  it("keeps an arrow attached when a person moves what it goes to", async () => {
    const arrow = (await items()).find(({ from, to }) => from === "ok" && to !== undefined)!;
    await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await drag(page.browser, [740, 340], [560, 300]);
    await until("the arrow to follow", async () => {
      const now = (await items()).find(({ id }) => id === arrow.id);
      return now && now.to === arrow.to && Math.abs(now.x - arrow.x) > 50;
    });
    await shot(page.browser, "arrow-followed");
  });

  it("takes a person's own last change back, not the other's", async () => {
    const before = (await items()).find(({ id }) => id === "test")!;
    await drag(other, [before.x + 40, before.y + 30].map((at, axis) => at + (axis === 0 ? 320 : 56)) as [number, number], [700, 700]);
    await new Promise((next) => setTimeout(next, 500));
    const moved = (await items()).find(({ id }) => id === "test")!;
    assert.notEqual(moved.x, before.x);
    const note = (await items()).find(({ kind }) => kind === "note")!;
    await page.browser.click('[aria-label="Undo"]');
    await until("the undo", async () => (await items()).find(({ kind, x }) => kind === "note" && Math.abs(x - note.x) > 50));
    assert.equal((await items()).find(({ id }) => id === "test")!.x, moved.x);
  });

  it("shows a pasted image to the other person", async () => {
    await page.browser.evaluate(`(async () => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 400, height: 400 });
      const pen = canvas.getContext("2d");
      // Noise: too big for one message to the server.
      const pixels = pen.createImageData(400, 400);
      for (let at = 0; at < pixels.data.length; at++) pixels.data[at] = at % 4 === 3 ? 255 : Math.random() * 255;
      pen.putImageData(pixels, 0, 0);
      const file = new File([await new Promise((done) => canvas.toBlob(done))], "noise.png", { type: "image/png" });
      const data = new DataTransfer();
      data.items.add(file);
      const target = document.querySelector("[data-whiteboard] canvas.interactive");
      const { x, y } = target.getBoundingClientRect();
      for (const type of ["dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: x + 200, clientY: y + 500 }));
    })()`);
    await until("the image", async () => (await items()).find(({ kind }) => kind === "image"));
    const last = await until("all of its parts", async () =>
      page.server.host.root(async (ctx) => {
        const store = await ctx.get(BoardStore, {});
        const { items } = await store.elements.ofBoard.page({ board }, 1000, ctx);
        const id = items.map(({ data }) => JSON.parse(data) as Element).find(({ type }) => type === "image")?.fileId as string | null;
        const first = id ? await store.file({ board, id, part: 0 }, ctx) : null;
        return first ? await store.file({ board, id: first.id, part: first.parts - 1 }, ctx) : undefined;
      }, context),
    );
    assert.ok(last && last.parts > 1);
    await new Promise((next) => setTimeout(next, 1500));
    await shot(other, "image-seen-by-second");
  });

  it("says that something is too big to save, until it is gone", async () => {
    const before = await items();
    const warning = `document.querySelector('[data-whiteboard]').innerText.includes("too big to save")`;
    assert.equal(await page.browser.evaluate(warning), false);
    await page.browser.evaluate(`(() => {
      const points = Array.from({ length: 40_000 }, (_, at) => [at / 100, at % 7]);
      const line = { id: "huge", type: "freedraw", x: 0, y: 0, width: 400, height: 6, points, pressures: [], simulatePressure: true };
      const data = new DataTransfer();
      data.setData("text/plain", JSON.stringify({ type: "excalidraw/clipboard", elements: [line], files: {} }));
      const target = document.querySelector("[data-whiteboard] canvas.interactive");
      const { x, y } = target.getBoundingClientRect();
      const at = { bubbles: true, clientX: x + 300, clientY: y + 300 };
      target.dispatchEvent(new PointerEvent("pointermove", at));
      document.dispatchEvent(new MouseEvent("mousemove", at));
      document.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
    })()`);
    await page.browser.wait(warning);
    await shot(page.browser, "too-big");
    assert.deepEqual(await items(), before);
    for (const type of ["keyDown", "keyUp"])
      await page.browser.call("Input.dispatchKeyEvent", { type, key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
    await page.browser.wait(`!${warning}`);
  });

  it("shows a person who opens it later the same board", async () => {
    const before = await items();
    await other.open(`${page.origin}/at/w/${agent.workspace}/t/${board}`);
    await other.wait(`document.querySelector('[role=toolbar] [aria-label="Sticky note"]')`);
    await new Promise((next) => setTimeout(next, 1500));
    assert.deepEqual(await items(), before, "looking changes nothing");
    await shot(other, "opened-later");
  });

  it("fills the pane beside a chat, and draws there", async () => {
    const { browser } = page;
    await other.open(`${page.origin}/at/w/${agent.workspace}/t/${board}`);
    const sizes = `(() => {
      const of = (one) => { const { width, height } = one.getBoundingClientRect(); return { width, height }; };
      const board = document.querySelector("[data-whiteboard]");
      return { board: of(board), canvas: of(board.querySelector("canvas.interactive")), room: innerHeight - board.getBoundingClientRect().top };
    })()`;
    type Size = { readonly width: number; readonly height: number };
    for (const height of [900, 480]) {
      await browser.size({ width: 1400, height, phone: false });
      await page.open(`/at/w/${agent.workspace}/-/~thing/${board}?app=pi.coding.app`);
      await browser.wait(`document.querySelector('[data-composer-footer]') && document.querySelector('[data-whiteboard] canvas.interactive')`);
      await new Promise((next) => setTimeout(next, 800));
      const { board: pane, canvas, room } = await browser.evaluate<{ board: Size; canvas: Size; room: number }>(sizes);
      assert.deepEqual([canvas, Math.round(room - pane.height)], [pane, 0]);
      await pick(browser, "Sticky note");
      await shot(browser, `beside-${height}`);
      await browser.wait(`document.querySelector('[role="img"][aria-label="1 other person here"]')`);
    }
    const before = (await items()).length;
    await pick(browser, "Pen");
    const { x, y } = await browser.evaluate<{ x: number; y: number }>(`document.querySelector("[data-whiteboard]").getBoundingClientRect().toJSON()`);
    await drag(browser, [x + 250, y + 300], [x + 400, y + 340]);
    await until("the drawing", async () => (await items()).length === before + 1 && (await items()).some(({ kind }) => kind === "drawing"));
    await shot(browser, "beside-drawn");
    for (let turn = 0; turn < 10; turn++)
      await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: x + 300, y: y + 200, deltaX: 500, deltaY: 800 });
    await new Promise((next) => setTimeout(next, 500));
    await pick(browser, "Pen");
    await drag(browser, [x + 200, y + 200], [x + 300, y + 260]);
    await until("the drawing far away", async () => (await items()).find((one) => one.kind === "drawing" && one.x > 4000 && one.y > 6000));
    await shot(browser, "beside-far");
  });

  it("follows Pi's theme, also when it changes", async () => {
    const { browser } = page;
    await browser.size(VIEWPORT);
    await page.open(`/at/w/${agent.workspace}/t/${board}`);
    await browser.wait(`document.querySelector('[data-whiteboard] canvas.interactive')`);
    const before = await items();
    const look = `(() => {
      const board = document.querySelector("[data-whiteboard]");
      const probe = document.body.appendChild(document.createElement("i"));
      probe.style.background = "var(--semantic-color-background-canvas)";
      const pi = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { same: getComputedStyle(board).backgroundColor === pi, dark: board.querySelector(".excalidraw").classList.contains("theme--dark") };
    })()`;
    for (const theme of ["light", "dark"]) {
      await browser.evaluate(`document.documentElement.dataset.colorScheme = "${theme}"`);
      await new Promise((next) => setTimeout(next, 500));
      assert.deepEqual(await browser.evaluate(look), { same: true, dark: theme === "dark" });
      await pick(browser, "Sticky note");
      await shot(browser, `theme-${theme}-tool`);
      await pick(browser, "Select");
      await browser.call("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "a",
        code: "KeyA",
        windowsVirtualKeyCode: 65,
        modifiers: process.platform === "darwin" ? 4 : 2,
      });
      await new Promise((next) => setTimeout(next, 300));
      await shot(browser, `theme-${theme}`);
      await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    }
    assert.deepEqual(await items(), before, "a theme is how a person sees the board, not part of it");
  });

  it("shows no errors on either page", () => {
    assert.deepEqual([page.browser.errors, other.errors, page.server.errors], [[], [], []]);
  });
});
