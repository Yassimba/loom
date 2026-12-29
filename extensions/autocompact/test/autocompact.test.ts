import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { BACKGROUND_CONTEXT as context, idOf, PI_WORKSPACE, type ThingId, ThingsList, until } from "@earendil-works/pi-roam/v1";
import {
  DESKTOP,
  owner as machineOwner,
  type OpenedPage,
  openPage,
  TEST_MODEL_PROVIDER,
  type TestHarness,
  testHarness,
  within,
} from "@earendil-works/pi-roam/v1/testing";
import { HarnessSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import type { Budget } from "../../../tui/src/roam/autocompact-kind.ts";
import { compactionFor } from "../src/policy.ts";

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy with the budget and all of
// Loom's page, whose parts can break each other.
const plugin = mkdtempSync(join(tmpdir(), "loom-autocompact-"));
const root = resolve(import.meta.dirname, "../../..");
const KIND = "tui/src/roam/autocompact-kind.ts";
const PAGE = ["web.tsx", "web.module.css", "extensions/person-tags", "extensions/pi-add-dir", "extensions/split-chat"];
for (const path of ["plugin.ts", "plugin.json", "extensions/autocompact", KIND, ...PAGE]) cpSync(join(root, path), join(plugin, path), { recursive: true });
// Beside tui/ the kind takes Roam from tui/node_modules, and this test needs the one it runs.
const own = mkdtempSync(join(tmpdir(), "loom-autocompact-kind-"));
symlinkSync(join(root, "node_modules"), join(own, "node_modules"), "junction");
cpSync(join(root, KIND), join(own, "kind.ts"));
after(() => {
  for (const dir of [plugin, own]) rmSync(dir, { recursive: true, force: true });
});
const { AutocompactKind, parseBudget }: typeof import("../../../tui/src/roam/autocompact-kind.ts") = await import(pathToFileURL(join(own, "kind.ts")).href);

it("reads a budget as people type it", () => {
  for (const text of ["400k", "400K", "0.4m", "400,000", "400000", "400_000", " 400 000 tokens", "400"]) assert.equal(parseBudget(text), 400_000, text);
  for (const text of ["", "k", "99k", "11m", "-400k", "1.2.3m", "lots", "default"]) assert.equal(parseBudget(text), undefined, text);
});

it("changes only the models with room for the budget", () => {
  const providers = [
    {
      id: "a",
      models: [
        { model: "big", contextWindow: 1_000_000 },
        { model: "same", contextWindow: 416_384 },
        { model: "small", contextWindow: 200_000 },
      ],
    },
  ];
  assert.deepEqual(compactionFor(400_000, providers), { modelOverrides: { "a/big": { reserveTokens: 600_000 } } });
  assert.deepEqual(compactionFor(null, providers), { modelOverrides: {} });
});

const node = Number(process.versions.node.split(".")[0]);
describe("the budget in Pi Roam", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  let session: TestHarness;

  before(async () => {
    writeFileSync(join(plugin, "package.json"), JSON.stringify({ type: "module" }));
    for (const [file, use, call] of [
      ["server.ts", "serveAutocompact", "(host) => serveAutocompact(host)"],
      ["worker.ts", "followBudget", "(host) => followBudget(host)"],
    ])
      writeFileSync(
        join(plugin, file),
        `import { defineFacet } from "@earendil-works/pi-roam/v1";\nimport { ${use} } from "./extensions/autocompact/${file}";\nexport default defineFacet(${call});\n`,
      );
    page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: machineOwner, viewport: DESKTOP }, context);
    session = await testHarness(page.server, { plugins: [plugin] }, context);
  });

  after(async () => {
    await session?.close(context);
    await page?.close(context);
  });

  /** The reserve a session's worker gives each model, once `done` with it. */
  async function reserves(done: (reserves: number[]) => boolean) {
    const settings = await session.host.registry(HarnessSettings, context);
    const of = (value: typeof settings.value) => Object.values(value.compaction?.modelOverrides ?? {}).map((each) => each.reserveTokens ?? 0);
    return of(await until(settings, (value) => done(of(value)), within("the worker follows the budget", context)));
  }

  async function budget(): Promise<Budget> {
    const client = await page.server.client(page.as, context);
    return client.root(async (ctx) => {
      const things = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: AutocompactKind.name, from: "here" });
      const [row] = (await until(things.list, (list) => list.rows.length > 0, ctx)).rows;
      const thing = idOf(AutocompactKind, row) as ThingId;
      const { tokens } = await ctx.get(AutocompactKind.contract, { workspace: PI_WORKSPACE, thing });
      assert.ok(tokens);
      return until(tokens, () => true, ctx);
    }, context);
  }

  async function choose(typed: string, choice: string) {
    const { browser } = page;
    const row = (text: string) => `[...document.querySelectorAll('[role="dialog"] button')].find((each) => each.textContent.includes(${JSON.stringify(text)}))`;
    const key = { key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: process.platform === "darwin" ? 4 : 2 };
    const isOpen = async () => {
      const { result } = (await browser.call("Runtime.evaluate", { expression: `!!document.querySelector('[role="dialog"] input')` })) as {
        result: { value: boolean };
      };
      return result.value;
    };
    const type = async (text: string) => {
      await browser.call("Runtime.evaluate", { expression: `document.querySelector('[role="dialog"] input').focus()` });
      await browser.call("Input.insertText", { text });
    };
    // A page that is still loading misses the key.
    while (!(await isOpen())) {
      for (const type of ["keyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, ...key });
      for (let i = 0; i < 20 && !(await isOpen()); i++) await delay(50);
    }
    await type("autocompact");
    await browser.wait(row("Set auto-compact budget"));
    await browser.call("Runtime.evaluate", { expression: `${row("Set auto-compact budget")}.click()` });
    await browser.wait(row("Pi’s default"));
    await type(typed);
    await browser.wait(`document.querySelector('[role="dialog"] input').value === ${JSON.stringify(typed)} && ${row(choice)}`);
    await browser.call("Runtime.evaluate", { expression: `${row(choice)}.click()` });
  }

  it("is set from the command menu and reaches a session at work, until it is cleared", async () => {
    await page.open("/");
    assert.equal(await budget(), null);
    assert.deepEqual(await reserves(() => true), []);

    await choose("100k", "100,000 tokens");
    assert.ok((await reserves((all) => all.length > 0)).every((reserve) => reserve > 16_384));
    assert.equal(await budget(), 100_000);

    await choose("default", "Pi’s default");
    await reserves((all) => all.length === 0);
    assert.equal(await budget(), null);
    assert.deepEqual(page.server.errors, []);
  });
});
