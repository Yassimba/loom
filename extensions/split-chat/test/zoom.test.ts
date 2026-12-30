// "Zoom the pane" from the places Pi's own doesn't reach, with Ctrl+Space Z as its key.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, type OpenedPage, openPage, owner } from "@earendil-works/pi-roam/v1/testing";

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const repo = mkdtempSync(join(tmpdir(), "split-chat-"));
cpSync(resolve(import.meta.dirname, ".."), join(repo, "extensions/split-chat"), { recursive: true });
writeFileSync(join(repo, "package.json"), JSON.stringify({ type: "module", chord: { plugins: ["extensions/split-chat"] } }));

const node = Number(process.versions.node.split(".")[0]);
const PANE = `document.querySelector("[data-pane-group][data-zoomed]") !== null`;
const seen = (selector: string) => `(document.querySelector('${selector}')?.getClientRects().length ?? 0) > 0`;
const FRAME = `(${seen("[data-title-bar]")} || ${seen("[data-coding-sidebar]")})`;

describe("zoom", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  let pi: WorkspaceId;
  let session: SessionId;
  const press = async (key: string, code: string, keyCode: number, modifiers = 0) => {
    for (const type of ["rawKeyDown", "keyUp"])
      await page.browser.call("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: keyCode, modifiers });
  };
  const zoom = async () => {
    await press(" ", "Space", 32, 2);
    await page.browser.wait(`document.querySelector("[data-key-pending]")`);
    await press("z", "KeyZ", 90);
  };

  before(async () => {
    page = await openPage({ plugins: [repo], as: owner, viewport: DESKTOP, ownServer: "its own keys" }, context);
    writeFileSync(join(page.server.dataDir, "keybindings.json"), JSON.stringify({ "pi.layout.zoom": { add: ["ctrl+space z"] } }));
    [pi, session] = await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const workspace = await things.pi({}, ctx);
      return [workspace, sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name: "Launch", input: {}, by }, ctx)).workspace)] as const;
    }, context);
  });
  after(async () => {
    await page?.close(context);
    rmSync(repo, { recursive: true, force: true });
  });

  it("gives a page without panes the whole window, and ends on another page", async () => {
    await page.open(`/at/w/${pi}?app=pi.coding.app`);
    await page.browser.wait(`${FRAME} && document.querySelector("[data-composer-field]")`);
    await zoom();
    await page.browser.wait(`!${FRAME}`);
    await zoom();
    await page.browser.wait(FRAME);
    await zoom();
    await page.browser.wait(`!${FRAME}`);
    await page.browser.evaluate(`document.querySelector('[data-coding-sidebar] a[href*="${session}"]').click()`);
    await page.browser.wait(`document.querySelector("[data-coding-area]") && ${FRAME}`);
  });

  it("gives a session's pane the whole window", async () => {
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await page.browser.wait(`${FRAME} && document.querySelector("[data-pane-group] [data-composer-field]")`);
    await zoom();
    await page.browser.wait(`${PANE} && !${FRAME} && document.querySelector("[data-pane-body]").getBoundingClientRect().top === 0`);
    await zoom();
    await page.browser.wait(`!(${PANE}) && ${FRAME}`);
  });

  it("zooms a terminal that has the focus", async () => {
    await page.open(`/at/w/${session}/-/~side/pi.terminals.pane?app=pi.coding.app`);
    await page.browser.wait(`document.querySelector("[data-terminals-new]")`);
    await page.browser.click("[data-terminals-new]");
    await page.browser.wait(`document.querySelector('[data-terminal-state="connected"], [data-terminal-state="live"], [data-terminal-state="open"]')`);
    await page.browser.click("[data-terminal-screen]");
    await page.browser.wait(`document.activeElement?.matches("[data-terminal-input]")`);
    await zoom();
    await page.browser.wait(`document.querySelector("[data-pane-group][data-zoomed] [data-terminal]")`);
    await zoom();
    await page.browser.wait(`!(${PANE})`);
  });

  it("shows no errors", () => assert.deepEqual([page.browser.errors, page.server.errors], [[], []]));
});
