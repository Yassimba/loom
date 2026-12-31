import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, sessionOf, ThingsList, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, DESKTOP, ids, type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { REPO } from "./copy.ts";

const node = Number(process.versions.node.split(".")[0]);

describe("the map of the agents", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  let review: SessionId;
  let broken: SessionId;
  const card = (name: string) => `[...document.querySelectorAll('.react-flow__node')].find((one) => one.querySelector('span').textContent === "${name}")`;

  before(async () => {
    page = await openPage({ plugins: [TEST_MODEL_PROVIDER, REPO], as: owner, viewport: DESKTOP }, context);
    await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const workspace = await things.pi({}, ctx);
      const script = [
        callAnswer("codemode", { code: 'await tools.pi__subagents__tools__spawn({ name: "reviewer", task: "Review the cart." }); return "spawned";' }),
        callAnswer("bash", { command: "sleep 60" }),
        callAnswer("bash", { command: "sleep 60" }),
      ];
      const provider = await testModelProvider(page.server, { workspace, by: page.as, script }, context);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
      const session = async (name: string) => sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name, input, by }, ctx)).workspace);
      review = await session("Review the diff");
      broken = await session("Fix login");
    }, context);
    await (await page.server.client(page.as, context)).root(async (ctx) => {
      const { list } = await ctx.get(ThingsList, { workspace: review, kind: AgentKind.name, from: "" });
      const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
      const thing = idOf(AgentKind, row!)!;
      const { main } = await ctx.get(AgentKind.contract, { workspace: review, thing });
      const conversation = (await until(main, (key) => key !== null, within("its conversation", ctx)))!;
      const chat = await ctx.get(AgentConversation, { session: review, conversation });
      await withTicks(chat, "send")!.submit({ parts: ["Have the diff reviewed"], whenBusy: "steer", requestId: uuidv7() }, ctx);
    }, context);
  });
  after(async () => {
    await page?.close(context);
  });

  it("opens from the sidebar and shows who does what, live", async () => {
    const { browser } = page;
    await page.open(`/at/w/${broken}?app=pi.coding.app`);
    await browser.wait(`document.querySelector('nav a[href*="yassimba.whiteboard.agent-graph"]')`);
    await browser.click('nav a[href*="yassimba.whiteboard.agent-graph"]');
    await browser.wait(`${card("reviewer")}?.textContent.includes("running bash")`);
    await browser.wait(`${card("Review the diff")}?.textContent.includes("running bash · 1 subagent")`);
    assert.equal(await browser.evaluate(`${card("Fix login")}.querySelector("small")`), null);
    await page.server.host.root(async (ctx) => setRowFacts(await ctx.get(Things, {}), SessionWorkspace, { row: broken, attention: "failed" }, ctx), context);
    await browser.wait(`${card("Fix login")}?.textContent.includes("failed")`);
  });

  it("opens a chat from its card", async () => {
    const { browser } = page;
    await browser.click(`.react-flow__node a[href*="${review}"]`);
    await browser.wait(`location.href.includes(${JSON.stringify(review)}) && document.body.innerText.includes("Have the diff reviewed")`);
    assert.deepEqual(browser.errors, []);
    assert.deepEqual(page.server.errors, []);
  });
});
