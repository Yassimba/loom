import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import { SIGNED_OUT_SCRIPT } from "../sign-in.ts";

/** Where a signed-out page at `address` goes; `undefined`: it stays. */
function goes(address: string, framed = false) {
  let to: string | undefined;
  const { hostname, pathname, search } = new URL(address);
  const window: { parent?: unknown } = {};
  window.parent = framed ? {} : window;
  const replace = (url: string) => {
    to = url;
  };
  runInNewContext(SIGNED_OUT_SCRIPT, { window, location: { hostname, pathname, search, replace } });
  return to;
}

describe("a signed-out page", () => {
  it("signs in with Radius at Pi's own address there, and comes back to where it was", () => {
    assert.equal(goes("https://abc.rdtun.com/at/w/1?app=x"), "/_pi-roam/sign-in/radius/#route=%2Fat%2Fw%2F1%3Fapp%3Dx");
  });

  it("stays as it is in Radius's frame, and at any other address", () => {
    assert.equal(goes("https://abc.rdtun.com/", true), undefined);
    for (const other of ["https://mac.example.ts.net/", "http://localhost:8799/", "https://rdtun.com.example.com/"]) assert.equal(goes(other), undefined);
  });
});

const node = Number(process.versions.node.split(".")[0]);
it("is in the page Pi serves", { skip: node < 26 && "Roam needs Node 26" }, async () => {
  const { BACKGROUND_CONTEXT: context } = await import("@earendil-works/pi-roam/v1");
  const { testServer } = await import("@earendil-works/pi-roam/v1/testing");
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const plugin = mkdtempSync(join(tmpdir(), "loom-radius-"));
  cpSync(resolve(import.meta.dirname, ".."), plugin, { recursive: true });
  const server = await testServer({ plugins: [plugin] }, context);
  try {
    const page = await (await fetch(`http://127.0.0.1:${server.port}/`, { headers: { accept: "text/html" } })).text();
    // Pi puts each script into the page as a JSON text.
    assert.ok(page.includes(JSON.stringify(SIGNED_OUT_SCRIPT)));
    assert.deepEqual(server.errors, []);
  } finally {
    await server.close(context);
    rmSync(plugin, { recursive: true, force: true });
  }
});
