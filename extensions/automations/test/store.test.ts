// What people have stored stays readable: written as version 1 did, read by the version of now.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
  BACKGROUND_CONTEXT as context,
  createHost,
  defineFacet,
  type EpochMs,
  type Facet,
  type Host,
  method,
  nul,
  obj,
  openStore,
  type PiRoamPrincipal,
  Server,
  sqliteBackend,
  str,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { AutomationId } from "../contract.ts";
import { automations as plugin } from "../plugin.ts";
import { Rows, RowsV1 } from "../store.ts";

// The name of the real store, whose tables these are.
const Old = plugin.local("store", { version: 1, params: {}, members: { put: method(obj({ automation: AutomationId }), nul()) } });
const New = plugin.local("store", { version: 1, params: {}, members: { when: method(obj({ automation: AutomationId }), obj({ json: str() })) } });
const when = { kind: "cron", cron: "0 8 * * *", timezone: "UTC" } as const;

it("reads a plan stored before it could have a webhook", async () => {
  const dir = mkdtempSync(join(tmpdir(), "automations-"));
  const automation = "a" as AutomationId;
  const old = defineFacet((host) => {
    host.serve(Old, (_params, self) => {
      const rows = self.table(RowsV1);
      const row = { task: "News", check: "", paused: false, nextAt: 0 as EpochMs, hook: "h", seen: "", stands: true, when };
      return {
        put: async ({ automation }, ctx) => {
          await self.tx((tx) => tx.put(rows, { automation, ...row }), ctx);
          return null;
        },
      };
    });
  });
  const now = defineFacet((host) => {
    host.serve(New, (_params, self) => {
      const rows = self.table(Rows);
      return { when: async (key, ctx) => ({ json: JSON.stringify((await self.tx((tx) => tx.get(rows, key), ctx))?.when) }) };
    });
  });
  try {
    await on(join(dir, "store.db"), old, async (host) => void (await (await host.get(Old, {}, context)).put({ automation }, context)));
    await on(join(dir, "store.db"), now, async (host) => {
      const { json } = await (await host.get(New, {}, context)).when({ automation }, context);
      assert.deepEqual(JSON.parse(json), when);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A host on the store at `path` with `facet`, for `work`. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
  const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
  const onError = (error: { kind: string }) => assert.fail(error.kind);
  const host = createHost<PiRoamPrincipal>({ address: Server(), principal: { kind: "server" }, principalKey: callerKey, store, onError });
  try {
    await host.load([{ name: "automations", facet }], context);
    await work(host);
  } finally {
    await host.close(context);
    await store.close(context);
  }
}
