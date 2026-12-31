import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, type TestHarness, type TestServer, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { DRAW_TOOL } from "../own.ts";

const node = Number(process.versions.node.split(".")[0]);
describe("an agent that draws a card", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  // Test a copy, because Pi Roam can't build a plugin from a folder that holds Pi Roam itself, here in node_modules.
  const loom = mkdtempSync(join(tmpdir(), "genui-draw-"));
  let server: TestServer;
  let agent: TestHarness;
  const draw = async (args: { parts?: string[]; card?: string }) => {
    agent.respond([fauxAssistantMessage([fauxToolCall(DRAW_TOOL, args)], { stopReason: "toolUse" }), fauxAssistantMessage([fauxText("Done.")])]);
    await agent.ask("Go on.", context);
    return agent.results().at(-1)!;
  };

  before(async () => {
    for (const path of ["extensions/genui", "extensions/whiteboard/use-dark.ts"])
      cpSync(resolve(import.meta.dirname, "../../..", path), join(loom, path), { recursive: true });
    writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", chord: { plugins: ["extensions/genui"] } }));
    server = await testServer({ plugins: [loom, TEST_MODEL_PROVIDER] }, context);
    agent = await testHarness(server, { plugins: [loom] }, context);
  });
  after(async () => {
    await agent?.close(context);
    await server?.close(context);
    rmSync(loom, { recursive: true, force: true });
  });

  it("reads what is wrong with it, learns the parts, and gets it shown", async () => {
    const refused = await draw({ card: "root = Col([Missing()])" });
    assert.equal(refused.isError, true);
    assert.match(refused.text, /Not shown, fix and send the whole card again:\n[\s\S]*Missing[\s\S]*You haven't asked for any parts yet/);
    assert.match((await draw({ parts: ["Badge"] })).text, /Badge\(/);
    const shown = await draw({ card: 'root = Col([Title("Limits"), Badge("New")])' });
    assert.equal(shown.isError, false);
    assert.match(shown.text, /Shown to the user/);
  });
});
