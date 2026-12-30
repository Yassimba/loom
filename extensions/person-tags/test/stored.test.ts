import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Tagged, TaggedElsewhere, TagsElsewhere } from "../contract.ts";
import { Pressed } from "../notifications/bells.ts";
import { Devices } from "../notifications/contract.ts";
import { Kept } from "../notifications/devices.ts";
import "./people.ts";

it("has a new version for each changed shape", () => {
  const shapes = [Tagged, TaggedElsewhere, Kept, Pressed].map(({ name, version, fingerprint }) => `${name} ${version} ${fingerprint}`);
  assert.deepEqual(shapes, [
    "yassimba.person-tags.tagged 1 62bdf937946eb00e:baa283d15d59bf94",
    "yassimba.person-tags.tagged-elsewhere 2 38314f83c226e2e2:baa283d15d59bf94",
    "yassimba.person-tags.devices 2 ca51b0adec3fe382",
    "yassimba.person-tags.bells 1 910962784f576afd",
  ]);
});

const node = Number(process.versions.node.split(".")[0]);
it("goes on with what version 1 stored", { skip: node < 26 && "Roam's session workers need Node 26" }, async () => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const plugin = mkdtempSync(join(tmpdir(), "loom-tags-stored-"));
  const now = resolve(import.meta.dirname, "..");
  cpSync(now, plugin, { recursive: true });
  const before = (file: string, ...changes: [string | RegExp, string][]) => {
    const old = changes.reduce(
      (text, [from, to]) => {
        assert.ok(typeof from === "string" ? text.includes(from) : from.test(text), `${from} is not in ${file}`);
        return text.replace(from, to);
      },
      readFileSync(join(now, file), "utf8"),
    );
    writeFileSync(join(plugin, file), old);
  };
  before("contract.ts", ["session: SessionId, from });", "session: SessionId });"], [/ {2}version: 2,[\s\S]*?\n\}\);/, "});"]);
  before("notifications/devices.ts", [", sound: opt(str()), tagSound: opt(str())", ""], ["version: 2", "version: 1"], [/ {2}migrate: .*\n/, ""]);

  const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
  try {
    const key = () => server.host.root(async (ctx) => (await ctx.get(Devices, {})).key.value, context);
    let first = "";
    while (!first) first = await key();
    cpSync(now, plugin, { recursive: true });
    await server.apply(context);
    assert.equal(await key(), first);
    const input = {
      conversation: "1",
      entry: 1,
      text: "hi",
      session: "01a2c856-2da6-75c2-a8df-e25273df137a" as SessionId,
      from: { pi: "p", name: "n", by: "Anna" },
    };
    const raised = await server.host.root(async (ctx) => (await ctx.get(TagsElsewhere, {})).raise({ input: input as never, key: "k" }, ctx), context);
    assert.ok(raised);
    assert.deepEqual(server.errors, []);
  } finally {
    await server.close(context);
    rmSync(plugin, { recursive: true, force: true });
  }
});
