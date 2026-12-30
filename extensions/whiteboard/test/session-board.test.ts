// The agent on its session's board without naming it, while a person has only the chat open.
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { builtInPlugin, type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER, type TestHarness, testHarness } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { SCRIPT_PATH } from "../vendor/address.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
type Working = { id: string; name?: string; status?: string };
const TOOLS = "tools.yassimba__whiteboard__board__";
const node = Number(process.versions.node.split(".")[0]);

describe("the session's board", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  let agent: TestHarness;
  let board: unknown;
  const run = async (code: string) => {
    agent.respond([fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }), fauxAssistantMessage([fauxText("Done.")])]);
    assert.equal((await agent.ask("Go on.", context)).status, "done");
    return agent.results().at(-1)!.text;
  };
  const asAgent = async (code: string) => {
    const text = await run(code);
    assert.ok(text.includes("{"), text);
    return JSON.parse(text.slice(text.indexOf("{"))) as Record<string, unknown>;
  };

  before(async () => {
    page = await openPage(
      { plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: { width: 1400, height: 850, phone: false }, ownServer: "an agent shares it" },
      context,
    );
    agent = await testHarness(page.server, { plugins: [ROOT, builtInPlugin("agent-to-agent")] }, context);
  });
  after(async () => {
    try {
      await agent?.close(context);
    } finally {
      await page?.close(context);
    }
  });

  it("says what to do while there is none", async () => {
    assert.deepEqual(await asAgent(`const { board, items } = await ${TOOLS}look({}); return { board, items };`), { board: null, items: [] });
    assert.match(await run(`return await ${TOOLS}change({ items: [{ id: "a", x: 0 }] });`), /no_board: .*draw makes it/);
  });

  it("makes it with the first drawing, and has no picture while nobody is there", async () => {
    const made = await asAgent(`
      const { board, ids, picture } = await ${TOOLS}draw({ picture: true, items: [
        { kind: "triangle", id: "roof", x: 0, y: 0, w: 300, h: 120, color: "red" },
        { kind: "rectangle", id: "wall", x: 20, y: 120, w: 260, h: 180, color: "orange" },
        { kind: "line", id: "ground", points: [{ x: -60, y: 300 }, { x: 360, y: 300 }], color: "green" },
      ] });
      return { board, items: ids, image: picture?.mimeType ?? null };`);
    assert.deepEqual([made.items, made.image], [["roof", "wall", "ground"], null]);
    board = made.board;
    const read = await asAgent(`const { board, items } = await ${TOOLS}look({}); return { board, kinds: items.map(({ kind }) => kind) };`);
    assert.deepEqual(read, { board, kinds: ["triangle", "rectangle", "line"] });
  });

  // The harness's worker is none that a page listens to, so the test opens the board where Pi's own `open` would.
  it("waits for a page that opens it to look, and answers a drawing with its picture", async () => {
    // The page gets the engine ahead: a slow computer needs longer for that than the agent waits.
    await page.browser.evaluate(`fetch("${SCRIPT_PATH}").then((script) => script.text()).then(() => true)`);
    const drawing = asAgent(
      `
      const { board, picture } = await ${TOOLS}draw({ picture: true, overlap: true, items: [
        { kind: "rectangle", id: "door", x: 120, y: 200, w: 60, h: 100, color: "violet" },
        { kind: "line", id: "star", points: [{ x: 420, y: 0 }, { x: 440, y: 50 }, { x: 490, y: 50 }, { x: 450, y: 80 }], closed: true, color: "yellow" },
      ] });
      const all = await ${TOOLS}look({ picture: true });
      return { board, image: (picture?.data.length ?? 0) > 1000, all: all.picture?.data.length ?? 0 };`.replace(
        "image?.data ?? null",
        "(picture?.data.length ?? 0) > 1000",
      ),
    );
    await new Promise((next) => setTimeout(next, 300));
    await page.open(`/at/w/${agent.workspace}/-/~thing/${board}?app=pi.coding.app`);
    const drawn = await drawing;
    assert.deepEqual([drawn.board, drawn.image, (drawn.all as number) > 1000], [board, true, true]);
    if (process.env.SHOTS) await page.browser.screenshot(join(process.env.SHOTS, "session-board.png"));
  });

  it("puts its own session on an item, and reads back what it does", async () => {
    const seen = await asAgent(`
      await ${TOOLS}change({ items: [{ id: "wall", sessions: { add: ["${agent.workspace}"] } }] });
      const { items } = await ${TOOLS}look({});
      return { on: items.find(({ id }) => id === "wall").sessions };`);
    const [one, ...rest] = seen.on as Working[];
    assert.deepEqual([one?.id, one?.name, rest], [agent.workspace, "Agent", []]);
    assert.ok(["working", "quiet"].includes(one!.status!));
  });

  it("tells what a session does that it has no role in, and refuses one that does not exist", async () => {
    const other = await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: (await owner(page.server, ctx)).person } as const;
      return (await makeWorkspace(things, SessionWorkspace, { workspace: await things.pi({}, ctx), name: "Add iDEAL", input: {}, by }, ctx)).workspace;
    }, context);
    const seen = await asAgent(`
      await ${TOOLS}change({ items: [{ id: "door", sessions: { add: ["${other}"] } }] });
      const { items } = await ${TOOLS}look({});
      return { on: items.find(({ id }) => id === "door").sessions };`);
    assert.deepEqual(seen.on, [{ id: other, name: "Add iDEAL", status: "quiet" }]);
    const none = "01a2c6c0-0000-7578-a1f4-000000000000";
    assert.match(
      await run(`return await ${TOOLS}change({ items: [{ id: "door", sessions: { add: ["${none}"] } }] });`),
      /no_session: .*is no session of this Pi/,
    );
    assert.match(
      await run(`return await ${TOOLS}draw({ items: [{ kind: "note", x: 900, y: 0, text: "x", sessions: ["${none}"] }] });`),
      /no_session: .*is no session of this Pi/,
    );
  });

  it("proposes a session for an item, and takes that back", async () => {
    const seen = await asAgent(`
      await ${TOOLS}draw({ items: [{ kind: "note", id: "cart", x: 0, y: 600, text: "Cart" }] });
      const task = async () => (await ${TOOLS}look({})).items.find(({ id }) => id === "cart").task ?? null;
      await ${TOOLS}change({ items: [{ id: "cart", task: "Build the cart." }] });
      const proposed = await task();
      await ${TOOLS}change({ items: [{ id: "cart", x: 40 }] });
      const kept = await task();
      await ${TOOLS}change({ items: [{ id: "cart", task: "" }] });
      return { proposed, kept, gone: await task() };`);
    assert.deepEqual(seen, { proposed: "Build the cart.", kept: "Build the cart.", gone: null });
  });

  it("shows no errors", () => assert.deepEqual([page.browser.errors, page.server.errors], [[], []]));
});
