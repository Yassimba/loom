// Whose icon the model picker shows for a provider: the one its kind registered, also for a guest of only this session.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";
import { arr, BACKGROUND_CONTEXT as context, editor, obj, opt, plugin, sessionOf, str } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  DESKTOP,
  ids,
  type OpenedPage,
  openPage,
  owner,
  PHONE,
  person,
  TEST_MODEL_PROVIDER,
  type TestServer,
  type Viewport,
} from "@earendil-works/pi-roam/v1/testing";

const theme = resolve(import.meta.dirname, "..");
const folder = mkdtempSync(join(tmpdir(), "loom-icons-"));
after(() => rmSync(folder, { recursive: true, force: true }));

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const copy = join(folder, "loom-theme");
cpSync(theme, copy, { recursive: true });
const { dependencies } = JSON.parse(readFileSync(join(theme, "package.json"), "utf8")) as { dependencies: Record<string, string> };
for (const name of [...Object.keys(dependencies), "@use-gesture/core"])
  cpSync(join(theme, "../../node_modules", name), join(copy, "node_modules", name), { recursive: true });

// Another plugin's provider: Roam's test provider, with an icon of its own.
const provider = join(folder, "provider");
cpSync(TEST_MODEL_PROVIDER, provider, { recursive: true });
// Only Roam's own plugins may have a name that starts with "pi." or leave out their version.
const manifest = { name: "test.provider", version: "1.0.0", title: "Provider", description: "A provider with an icon." };
writeFileSync(join(provider, "plugin.json"), JSON.stringify(manifest));
const contract = join(provider, "contract.ts");
writeFileSync(contract, readFileSync(contract, "utf8").replaceAll("pi.test-model-provider", manifest.name));
const FauxModelProvider = plugin(manifest.name).thing("faux", {
  implements: ModelProvider,
  version: 2,
  make: { atLeast: editor, for: "people" },
  ticks: {},
  input: obj({ script: opt(arr(str({ max: 10_000 }))) }),
});
writeFileSync(
  join(provider, "web.tsx"),
  `import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { thingPage } from "@earendil-works/pi-roam/v1/web";
import { FauxModelProvider, fauxPlugin } from "./contract.ts";
const messages = fauxPlugin.messages({ en: { title: "Faux" } });
export default defineFacet((_host, self) => {
  thingPage(self, FauxModelProvider, { title: messages.message("title"), icon: () => <svg data-own-icon="" />, views: [] });
  self.contribute(Translations, messages.translations);
});
`,
);

const model = { id: "built-in-1", name: "Built in", contextWindow: 1000, maxTokens: 100 };

/** Opens a session with a provider from another plugin and OpenAI, and notes every letter shown for a provider. */
async function openSession(as: "owner" | "guest", viewport: Viewport): Promise<OpenedPage> {
  let session = "";
  const signIn = async (server: TestServer) => {
    const signedIn = await owner(server, context);
    const by = { kind: "person", person: signedIn.person } as const;
    writeFileSync(join(server.dataDir, "models.json"), JSON.stringify({ providers: { openai: { apiKey: "test", models: [model] } } }));
    const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
    session = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const { thing } = await makeThing(things, FauxModelProvider, { workspace: pi, name: "Renamed", input: {}, by }, ctx);
      const input = { model: { provider: thing as ProviderId, model: ids.model("faux-1"), thinking: "off" as const } };
      const made = await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Icons", input, by }, ctx);
      return sessionOf(made.workspace);
    }, context);
    return as === "owner" ? signedIn : person(server, { name: "Guest", in: [ids.workspace(session)] }, context);
  };
  const page = await openPage({ plugins: [copy, provider], as: signIn, viewport }, context);
  await page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.letters = []; new MutationObserver(() => {
      for (const mark of document.querySelectorAll("[data-provider-mark]")) if (mark.textContent !== "") window.letters.push(mark.textContent);
    }).observe(document, { childList: true, subtree: true });`,
  });
  await page.open(`/at/w/${session}?app=pi.coding.app`);
  return page;
}

const node = Number(process.versions.node.split(".")[0]);
describe("the icons in the model picker", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  for (const [as, viewport, list] of [
    ["owner", DESKTOP, "[data-loom-model-panel]"],
    ["guest", DESKTOP, "[data-loom-model-panel]"],
    ["guest", PHONE, "[data-loom-model-sheet]"],
  ] as const)
    it(`come from the provider's kind, for the ${as} on a ${viewport.phone ? "phone" : "computer"}`, async (t) => {
      const page = await openSession(as, viewport);
      t.after(() => page.close(context));
      const { browser } = page;
      await browser.wait(`document.querySelector("[data-loom-models] [data-own-icon]")`);
      await browser.click("[data-loom-models]");
      await browser.wait(`document.querySelector("${list}")`);
      if (viewport.phone) await browser.click("[data-loom-all]");
      await browser.wait(`document.querySelector("${list} [data-own-icon]")`);
      await browser.wait(`document.querySelector('${list} [data-provider-mark="openai"] path')`);
      assert.deepEqual(await browser.evaluate("window.letters"), []);
      assert.deepEqual(browser.errors, []);
    });
});
