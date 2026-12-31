import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { BACKGROUND_CONTEXT as context, idOf, PI_WORKSPACE, ThingsList, until, withTicks } from "@earendil-works/pi-roam/v1";
import { owner, TEST_MODEL_PROVIDER, type TestHarness, type TestServer, testHarness, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { HarnessSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import type { Budget } from "../../../tui/src/roam/autocompact-kind.ts";
import { compactionFor, contextLimit } from "../src/policy.ts";

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const plugin = mkdtempSync(join(tmpdir(), "loom-autocompact-"));
const root = resolve(import.meta.dirname, "../../..");
const KIND = "tui/src/roam/autocompact-kind.ts";
for (const path of ["extensions/autocompact", KIND]) cpSync(join(root, path), join(plugin, path), { recursive: true });
writeFileSync(join(plugin, "package.json"), JSON.stringify({ type: "module", chord: { plugins: ["extensions/autocompact"] } }));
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

it("shows the budget as the limit, only where it applies", () => {
  assert.equal(contextLimit(300_000, 1_000_000), 300_000);
  assert.equal(contextLimit(300_000, 272_000), 272_000);
  assert.equal(contextLimit(300_000, 316_384), 316_384);
  assert.equal(contextLimit(null, 1_000_000), 1_000_000);
});

const node = Number(process.versions.node.split(".")[0]);
describe("the budget in Pi Roam", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let server: TestServer;
  let session: TestHarness;

  before(async () => {
    server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
    session = await testHarness(server, { plugins: [plugin] }, context);
  });

  after(async () => {
    await session?.close(context);
    await server?.close(context);
  });

  async function reserves(done: (reserves: number[]) => boolean) {
    const settings = await session.host.registry(HarnessSettings, context);
    const of = (value: typeof settings.value) => Object.values(value.compaction?.modelOverrides ?? {}).map((each) => each.reserveTokens ?? 0);
    return of(await until(settings, (value) => done(of(value)), within("the worker follows the budget", context)));
  }

  async function set(tokens: Budget) {
    const client = await server.client(await owner(server, context), context);
    await client.root(async (ctx) => {
      const things = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: AutocompactKind.name, from: "here" });
      const [row] = (await until(things.list, (list) => list.rows.length > 0, ctx)).rows;
      const ref = await ctx.get(AutocompactKind.contract, { workspace: PI_WORKSPACE, thing: idOf(AutocompactKind, row!)! });
      await withTicks(ref, "edit")!.set({ tokens }, ctx);
    }, context);
  }

  it("reaches a session at work, until it is cleared", async () => {
    assert.deepEqual(await reserves(() => true), []);
    await set(100_000);
    assert.ok((await reserves((all) => all.length > 0)).every((reserve) => reserve > 16_384));
    await set(null);
    await reserves((all) => all.length === 0);
    assert.deepEqual(server.errors, []);
  });
});
