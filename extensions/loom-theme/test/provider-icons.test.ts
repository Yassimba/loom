// The model picker draws each provider's icon by the provider's kind. The guest has a role in the session only, not where the providers live.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  DESKTOP,
  ids,
  openPage,
  owner,
  PHONE,
  person,
  TEST_MODEL_PROVIDER,
  type TestServer,
  testModelProvider,
  type Viewport,
} from "@earendil-works/pi-roam/v1/testing";

// Roam takes a plugin's packages only from the plugin's own folder, and npm puts them in the repo's: test a copy that has them.
const source = resolve(import.meta.dirname, "..");
const theme = mkdtempSync(join(tmpdir(), "loom-theme-"));
after(() => rmSync(theme, { recursive: true, force: true }));
cpSync(source, theme, { recursive: true });
const { dependencies } = JSON.parse(readFileSync(join(source, "package.json"), "utf8")) as { dependencies: Record<string, string> };
for (const name of [...Object.keys(dependencies), "@use-gesture/core"])
  cpSync(join(source, "../../node_modules", name), join(theme, "node_modules", name), { recursive: true });

const PLUGIN_KIND = "pi.test-model-provider.faux";
const model = { id: "gpt", name: "GPT", contextWindow: 1000, maxTokens: 100 };

/** Opens, as a guest, a session with OpenAI and a plugin's provider. `window.marks` collects every mark that ever shows. */
async function openAsGuest(viewport: Viewport) {
  let session = "";
  const as = async (server: TestServer) => {
    writeFileSync(join(server.dataDir, "models.json"), JSON.stringify({ providers: { openai: { apiKey: "test", models: [model] } } }));
    const machineOwner = await owner(server, context);
    const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
    const provider = await testModelProvider(server, { workspace: pi, by: machineOwner, name: "Renamed" }, context);
    const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
    const by = { kind: "person", person: machineOwner.person } as const;
    session = await server.host.root(async (ctx) => {
      const made = await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, { workspace: pi, name: "Icons", input, by }, ctx);
      return sessionOf(made.workspace);
    }, context);
    return person(server, { name: "Guest", in: [ids.workspace(session)] }, context);
  };
  const page = await openPage({ plugins: [theme, TEST_MODEL_PROVIDER], as, viewport }, context);
  await page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.marks = new Set(); new MutationObserver(() => {
      for (const mark of document.querySelectorAll("[data-provider-mark]")) window.marks.add(mark.dataset.providerMark);
    }).observe(document, { childList: true, subtree: true });`,
  });
  await page.open(`/at/w/${session}?app=pi.coding.app`);
  return page;
}

const node = Number(process.versions.node.split(".")[0]);
describe("the model picker's icons", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  for (const [device, viewport, list] of [
    ["computer", DESKTOP, "[data-loom-model-panel]"],
    ["phone", PHONE, "[data-loom-model-sheet]"],
  ] as const)
    it(`are those of the providers' kinds from the first one shown, on a ${device}`, async (t) => {
      const page = await openAsGuest(viewport);
      t.after(() => page.close(context));
      const { browser } = page;
      await browser.wait(`document.querySelector('[data-loom-models] [data-provider-mark="${PLUGIN_KIND}"]')`);
      await browser.click("[data-loom-models]");
      await browser.wait(`document.querySelector("${list}")`);
      if (viewport.phone) await browser.click("[data-loom-all]");
      for (const mark of ["openai", PLUGIN_KIND]) await browser.wait(`document.querySelector('${list} [data-provider-mark="${mark}"]')`);
      assert.deepEqual(await browser.evaluate("[...window.marks].sort()"), ["openai", PLUGIN_KIND]);
      assert.deepEqual(browser.errors, []);
    });
});
