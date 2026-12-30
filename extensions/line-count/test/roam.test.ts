import assert from "node:assert/strict";
import { chmodSync, cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type TypedPath } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { builtInPlugin, TEST_MODEL_PROVIDER, type TestHarness, type TestServer, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const loom = mkdtempSync(join(tmpdir(), "line-count-"));
cpSync(resolve(import.meta.dirname, ".."), join(loom, "line-count"), { recursive: true });
writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", chord: { plugins: ["line-count"] } }));
// A stand-in, as CI has no tokei.
const OUTPUT = JSON.stringify({ Rust: { reports: [{ name: "a.rs", stats: { code: 5, comments: 1, blanks: 1, blobs: {} } }] }, Total: { reports: [] } });
writeFileSync(join(loom, "tokei"), `#!/bin/sh\necho '${OUTPUT}'\n`);
chmodSync(join(loom, "tokei"), 0o755);

const node = Number(process.versions.node.split(".")[0]);
describe("an agent in Pi Roam", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  const { PATH } = process.env;
  let server: TestServer;
  let session: TestHarness;
  before(async () => {
    process.env.PATH = `${loom}${delimiter}${PATH}`;
    server = await testServer({ plugins: [loom, TEST_MODEL_PROVIDER] }, ctx);
    const machine = await server.host.root(async (root) => (await root.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId, ctx);
    const location = { machine, folder: loom as TypedPath } as Location;
    session = await testHarness(server, { plugins: [loom, builtInPlugin("environments")], location }, ctx);
  });
  after(async () => {
    process.env.PATH = PATH;
    await session?.close(ctx);
    await server?.close(ctx);
    rmSync(loom, { recursive: true, force: true });
  });

  test("is told to count with the tool, and gets its numbers", async () => {
    session.respond([
      fauxAssistantMessage([fauxToolCall("count_lines", { paths: ["a.rs"], detailed: true })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("7 lines.")]),
    ]);
    await session.ask("How long is a.rs?", ctx);
    assert.match(session.sections().get("line-count") ?? "", /every line count you state, even a rough one, from count_lines, called again after files change/);
    assert.deepEqual(JSON.parse(session.results().at(-1)?.text ?? "").total, { files: 1, lines: 7, code: 5, comments: 1, blanks: 1 });
  });
});
