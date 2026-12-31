import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";

const node = Number(process.versions.node.split(".")[0]);
const ROOT = resolve(import.meta.dirname, "../../..");
const PLUGIN = "extensions/system-resources";
const FOOT = "[data-coding-sidebar] [data-coding-rail-foot]";
const MARK = `${FOOT} [data-system-resources]`;
const DETAILS = "[data-system-resources-details]";

it("shows how busy this computer is in the sidebar's foot, with the details on a press", { skip: node < 26 && "Roam needs Node 26" }, async (t) => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const folder = mkdtempSync(join(tmpdir(), "system-resources-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const path of [PLUGIN, "extensions/subscriptions", "node_modules/systeminformation"]) cpSync(join(ROOT, path), join(folder, path), { recursive: true });
  writeFileSync(join(folder, "package.json"), JSON.stringify({ type: "module", workspaces: ["extensions/*"], chord: { plugins: [PLUGIN] } }));
  const page = await openPage({ plugins: [folder, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
  t.after(() => page.close(context));
  const { browser, server } = page;

  await page.open("/?app=pi.coding.app");
  await browser.wait(`document.querySelector('${MARK}')`);
  const read = (script: string) => browser.evaluate(script) as Promise<string>;
  assert.match(await read(`document.querySelector('${MARK}').ariaLabel`), /^System resources: CPU \d+%, memory \d+%, disk \d+%$/);
  assert.equal(await read(`[...document.querySelectorAll('${MARK} [data-bar]')].map((bar) => bar.dataset.bar).join()`), "cpu,memory,disk");

  await browser.click(MARK);
  await browser.wait(`document.querySelectorAll('${DETAILS} tbody th').length > 0`);
  assert.match(await read(`document.querySelector('${DETAILS}').textContent`), /CPU\d+%Memory\d+%[\d.,]+ GB of [\d.,]+ GB.*Disk\d+%.* free.*Busiest programs/);
  if (process.env.SHOT) writeFileSync(process.env.SHOT, Buffer.from(((await browser.call("Page.captureScreenshot", {})) as { data: string }).data, "base64"));
  assert.deepEqual([server.errors, browser.errors], [[], []]);
});
