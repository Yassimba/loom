import assert from "node:assert/strict";
import { cpSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import {
  BACKGROUND_CONTEXT as context,
  idOf,
  type SessionId,
  sessionOf,
  ThingsList,
  type TypedPath,
  until,
  uuidv7,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  callAnswer,
  DESKTOP,
  ids,
  type OpenedPage,
  openPage,
  owner,
  PHONE,
  TEST_MODEL_PROVIDER,
  testModelProvider,
  within,
} from "@earendil-works/pi-roam/v1/testing";

const node = Number(process.versions.node.split(".")[0]);

/** A picture in one color. */
function png(width: number, height: number, color: readonly number[]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0]);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  const row = Buffer.from([0, ...Array.from({ length: width }, () => color).flat()]);
  const rows = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

describe("the images in the chat", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const plugin = mkdtempSync(join(tmpdir(), "image-strip-"));
  const app = realpathSync(mkdtempSync(join(tmpdir(), "image-strip-app-")));
  let page: OpenedPage;
  let session: SessionId;

  const groups = `[...document.querySelectorAll("[data-chat-images]")]`;
  const last = `${groups}.at(-1)`;
  const viewer = `document.querySelector("[data-chat-images-viewer]")`;
  const strip = `document.querySelector("[data-chat-images-strip]")`;
  const current = `${strip}.querySelector("[aria-current=true]").title`;
  /** For each group: the words of the line above it, then what is in it. */
  const drawn = `${groups}.map((group) => [
    group.closest("[data-scroll-anchor]").innerText,
    ...[...group.querySelectorAll("li")].map((each) => each.querySelector("img")?.alt ?? each.innerText),
  ])`;
  const key = async (name: string) => {
    for (const type of ["keyDown", "keyUp"])
      await page.browser.call("Input.dispatchKeyEvent", { type, key: name, code: name, windowsVirtualKeyCode: { Escape: 27, ArrowRight: 39 }[name] });
  };
  const shot = (name: string) => (process.env.SHOTS ? page.browser.screenshot(join(process.env.SHOTS, `${name}.png`)) : undefined);
  const say = async (text: string) =>
    (await page.server.client(page.as, context)).root(async (ctx) => {
      const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
      const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
      const thing = row && idOf(AgentKind, row);
      assert.ok(thing);
      const { main } = await ctx.get(AgentKind.contract, { workspace: session, thing });
      const conversation = await until(main, (each) => each !== null, within("its conversation", ctx));
      assert.ok(conversation);
      const chat = withTicks(await ctx.get(AgentConversation, { session, conversation }), "send");
      await chat?.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
    }, context);

  before(async () => {
    cpSync(join(import.meta.dirname, ".."), plugin, { recursive: true, filter: (path) => !/node_modules|\/test$/.test(path) });
    writeFileSync(join(app, "home.png"), png(1200, 800, [200, 70, 40]));
    writeFileSync(join(app, "seen.png"), png(300, 200, [40, 90, 200]));
    writeFileSync(join(app, "quiet.png"), png(300, 200, [150, 60, 190]));
    for (let n = 1; n <= 13; n++) writeFileSync(join(app, `step-${n}.png`), png(300, 200, [n * 18, 160, 90]));
    page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
    session = await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const project = await makeWorkspace(things, Project, { workspace: await things.pi({}, ctx), name: "App", input: { folder: app as TypedPath }, by }, ctx);
      const script = [
        // Each agent starts at the top of this script, so the subagent also looks at the shop first.
        callAnswer("read", { path: "home.png" }),
        "Hello",
        callAnswer("codemode", {
          code: 'await tools.pi__subagents__tools__spawn({ name: "reviewer", task: "Look at the shop." }); await tools.bash({ command: "sleep 2" }); const [seen] = await Promise.all(["seen", "quiet"].map((name) => tools.read({ path: name + ".png" }))); image(seen);',
        }),
        ...Array.from({ length: 13 }, (_, n) => callAnswer("read", { path: `step-${n + 1}.png` })),
        callAnswer("bash", { command: "sleep 60" }),
      ];
      const provider = await testModelProvider(page.server, { workspace: project.workspace, by: page.as, script }, context);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: project.workspace, name: "Shop", input, by }, ctx)).workspace);
    }, context);
    await page.open(`/at/w/${session}?app=pi.coding.app`);
  });
  after(async () => {
    await page?.close(context);
    for (const dir of [plugin, app]) rmSync(dir, { recursive: true, force: true });
  });

  it("takes no room before an agent looked at an image", async () => {
    await page.browser.wait(`document.querySelector("[data-composer-field]")`);
    assert.deepEqual(await page.browser.evaluate(drawn), []);
    assert.equal(await page.browser.evaluate(`document.querySelector("[data-composer-below]")?.offsetHeight ?? 0`), 0);
  });

  it("shows the images under the work they belong to, the newest first", async () => {
    await say("How is the shop?");
    await page.browser.wait(`${groups}.length === 1 && document.body.innerText.includes("Hello")`);
    await say("Have it reviewed, and try each step");
    await page.browser.wait(`${last}?.innerText === "+9"`);
    await page.browser.wait(`${last}.querySelectorAll("img").length === 4`);
    await shot("chat");
    assert.deepEqual(await page.browser.evaluate(`${drawn}.map(([, ...images], at) => (at === 1 ? images.sort() : images))`), [
      ["home.png"],
      ["home.png, reviewer", "quiet.png", "seen.png"].sort(),
      ["step-13.png", "step-12.png", "step-11.png", "step-10.png", "+9"],
    ]);
    const lines = (await page.browser.evaluate(`${drawn}.map(([line]) => line)`)) as string[];
    for (const [at, words] of ["Read a file", "Ran a script", "step-1.png"].entries()) assert.match(lines[at] ?? "", new RegExp(words));
    assert.match(lines[1] ?? "", /reviewer/);
  });

  it("opens one full size, and goes through all images of that work", async () => {
    await page.browser.evaluate(`${last}.querySelector("li:nth-child(4) button").click()`);
    await page.browser.wait(`${viewer}?.innerText.includes("step-10.png · 4 of 13")`);
    await page.browser.wait(`${viewer}.getAnimations({ subtree: true }).every(({ playState }) => playState === "finished")`);
    await shot("viewer");
    assert.match(String(await page.browser.evaluate(`getComputedStyle(${viewer}.parentElement.querySelector("[class*=backdrop]")).backdropFilter`)), /blur/);
    await key("ArrowRight");
    await page.browser.wait(`${viewer}?.innerText.includes("step-9.png · 5 of 13")`);
  });

  it("shows all of them small in the viewer, and goes to the one you select", async () => {
    await page.browser.wait(`${strip}.querySelectorAll("img").length === 13`);
    await page.browser.wait(`${current} === "step-9.png"`);
    await page.browser.evaluate(`${strip}.querySelector("[title='step-3.png']").click()`);
    await page.browser.wait(`${viewer}.innerText.includes("step-3.png · 11 of 13") && ${current} === "step-3.png"`);
    await page.browser.wait(`${viewer}.querySelector("[data-current][data-status=loaded] img").naturalWidth === 300`);
    const gap = `${strip}.getBoundingClientRect().top - ${viewer}.querySelector("[data-current] img").getBoundingClientRect().bottom`;
    assert.ok(Number(await page.browser.evaluate(gap)) > 0);
    await shot("strip");
  });

  it("closes with Escape, and a second one does not stop the agent", async () => {
    await key("Escape");
    // Into the image that the viewer showed last, which was behind the +9.
    await page.browser.wait(`!${viewer} && document.activeElement.title === "step-3.png" && ${last}.contains(document.activeElement)`);
    await key("Escape");
  });

  it("shows the rest in place", async () => {
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await page.browser.wait(`${last}?.innerText === "+9"`);
    await page.browser.evaluate(`${last}.querySelector("li:last-child button").click()`);
    await page.browser.wait(`${last}.querySelectorAll("img").length === 13`);
    assert.ok(await page.browser.evaluate(`document.activeElement === ${last}`));
    await shot("all");
  });

  it("shows them again after a reload, and on a phone without a wider page", async () => {
    await page.browser.call("Emulation.setDeviceMetricsOverride", { ...PHONE, deviceScaleFactor: 2, mobile: true });
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await page.browser.wait(`${groups}.length === 3 && ${last}.querySelectorAll("img").length === 4`);
    assert.ok(await page.browser.evaluate(`document.documentElement.scrollWidth <= innerWidth`));
    // The second Escape from before would have stopped it by now.
    assert.ok(await page.browser.evaluate(`document.body.innerText.includes("Running sleep 60")`));
    await shot("phone");
    await page.browser.evaluate(`${last}.querySelector("button").click()`);
    await page.browser.wait(`${viewer}?.getAnimations({ subtree: true }).every(({ playState }) => playState === "finished") && ${current} === "step-13.png"`);
    assert.ok(await page.browser.evaluate(`${strip}.scrollWidth > ${strip}.clientWidth && ${strip}.getBoundingClientRect().right <= innerWidth`));
    await shot("phone-viewer");
    await key("Escape");
    await page.browser.wait(`!${viewer}`);
    assert.deepEqual(page.browser.errors, []);
    assert.deepEqual(page.server.errors, []);
  });

  it("shows only its own images in a subagent's chat", async () => {
    await page.browser.call("Emulation.setDeviceMetricsOverride", { ...DESKTOP, deviceScaleFactor: 1, mobile: false });
    await page.browser.evaluate(`document.querySelector("[data-subagents-summary]").click()`);
    await page.browser.wait(`document.querySelector("[data-subagents-list] [data-subagents-row=reviewer] :is(a, button)")`);
    await page.browser.evaluate(`document.querySelector("[data-subagents-list] [data-subagents-row=reviewer] :is(a, button)").click()`);
    await page.browser.wait(`document.querySelector("[data-subagents-pane] [data-chat-images] img")?.alt === "home.png"`);
    await shot("subagent");
    assert.equal(await page.browser.evaluate(`document.querySelectorAll("[data-subagents-pane] [data-chat-images] li").length`), 1);
  });
});
