import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, until, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, type OpenedPage, openPage, owner, type PagePerson, person, within } from "@earendil-works/pi-roam/v1/testing";

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const plugin = mkdtempSync(join(tmpdir(), "loom-private-"));
const root = resolve(import.meta.dirname, "../../..");
for (const path of ["extensions/shared-pis", "extensions/person-tags", "hosts/asker.ts"])
  cpSync(join(root, path), join(plugin, path), { recursive: true, filter: (file) => !/\/(node_modules|test)$/.test(file) });
writeFileSync(join(plugin, "package.json"), JSON.stringify({ type: "module", chord: { plugins: ["extensions/shared-pis"] } }));

const node = Number(process.versions.node.split(".")[0]);
describe("private sessions", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  let session: SessionId;
  let rob: PagePerson;
  const shot = (name: string) => (process.env.SHOTS ? page.browser.screenshot(join(process.env.SHOTS, `${name}.png`)) : undefined);
  const press = (within: string, text: string) => {
    const button = `[...document.querySelectorAll(${JSON.stringify(within)})].find((one) => one.textContent.trim().startsWith(${JSON.stringify(text)}))`;
    return page.browser.wait(button).then(() => page.browser.evaluate(`${button}.click()`));
  };

  async function robSees(workspace: WorkspaceId) {
    const client = await page.server.client(rob, context);
    return client.root(async (ctx) => (await ctx.get(Workspace, { workspace })).info.value.present, context).catch(() => false);
  }
  const isPrivate = (workspace: WorkspaceId, wanted: boolean) =>
    page.server.host.root(async (ctx) => {
      const { info } = await ctx.get(Workspace, { workspace });
      await until(info, (now) => now.present && now.private === wanted, within(`private: ${wanted}`, ctx));
    }, context);

  async function menu(workspace: WorkspaceId, { browser } = page) {
    const row = `document.querySelector('[data-coding-row="${workspace}"]')`;
    await browser.wait(row);
    await browser.evaluate(
      `(() => { const { x, y, height } = ${row}.getBoundingClientRect(); ${row}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: x + 20, clientY: y + height / 2 })); })()`,
    );
    await browser.wait(`document.querySelector('[role="menu"]')`);
    return browser.evaluate<string>(`document.querySelector('[role="menu"]').textContent`);
  }

  async function runCommand(name: string) {
    const key = { key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: process.platform === "darwin" ? 4 : 2 };
    for (const type of ["rawKeyDown", "keyUp"]) await page.browser.call("Input.dispatchKeyEvent", { type, ...key });
    await page.browser.wait(`document.querySelector('[role="dialog"] input')`);
    await page.browser.type('[role="dialog"] input', name);
    await press('[role="dialog"] button', name);
  }

  before(async () => {
    page = await openPage({ plugins: [plugin], as: owner, viewport: DESKTOP }, context);
    const pi = await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const workspace = await things.pi({}, ctx);
      session = sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name: "Launch", input: {}, by }, ctx)).workspace);
      return workspace;
    }, context);
    rob = await person(page.server, { name: "Rob", in: [pi], role: "participant" }, context);
    await page.open(`/at/w/${session}?app=pi.coding.app`);
  });
  after(async () => {
    await page?.close(context);
    rmSync(plugin, { recursive: true, force: true });
  });

  it("hides a session from its menu, and shares it again", async () => {
    assert.equal(await robSees(session), true, "a session starts shared");
    assert.doesNotMatch(await menu(session), /Share again/);
    await shot("menu");
    await press('[role="menuitem"]', "Make private");
    await isPrivate(session, true);
    assert.equal(await robSees(session), false);
    await page.browser.wait(`document.querySelector('[data-coding-access="private"]') && !document.querySelector('[role="menu"]')`);
    await shot("private");

    assert.doesNotMatch(await menu(session), /Make private/);
    await press('[role="menuitem"]', "Share again");
    await isPrivate(session, false);
    assert.equal(await robSees(session), true);
  });

  it("does so from the command menu too", async () => {
    await page.browser.wait(`!document.querySelector('[role="menu"]')`);
    await runCommand("Make session private");
    await isPrivate(session, true);
    await page.browser.wait(`!document.querySelector('[role="dialog"] input')`);
    await runCommand("Share session again");
    await isPrivate(session, false);
  });

  it("starts a session that was never shared", async () => {
    await press("[data-coding-rail-actions] button", "New private session");
    await page.browser.wait(`document.querySelector('[data-coding-access="private"]') && document.querySelector("[data-composer-footer]")`);
    const made = await page.browser.evaluate<WorkspaceId>(
      `document.querySelector('[data-coding-access="private"]').closest("[data-coding-row]")?.dataset.codingRow ?? [...document.querySelectorAll("[data-coding-row]")].find((row) => row.dataset.codingRow !== "${session}").dataset.codingRow`,
    );
    assert.notEqual(made, session);
    await isPrivate(made, true);
    assert.equal(await robSees(made), false);
    await shot("new");
  });

  it("shows no errors", () => assert.deepEqual([page.browser.errors, page.server.errors], [[], []]));

  it("offers nothing to someone who may only join in", async () => {
    let joined: SessionId | undefined;
    const as = async (server: OpenedPage["server"]) => {
      const { person: maker } = await owner(server, context);
      const pi = await server.host.root(async (ctx) => {
        const things = await ctx.get(Things, {});
        const workspace = await things.pi({}, ctx);
        const by = { kind: "person", person: maker } as const;
        joined = sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name: "Launch", input: {}, by }, ctx)).workspace);
        return workspace;
      }, context);
      return person(server, { name: "Rob", in: [pi], role: "participant" }, context);
    };
    const theirs = await openPage({ plugins: [plugin], as, viewport: DESKTOP }, context);
    try {
      await theirs.open(`/at/w/${joined}?app=pi.coding.app`);
      await theirs.browser.wait(`document.querySelector('[data-coding-row="${joined}"]')`);
      assert.doesNotMatch(await menu(joined as SessionId, theirs), /Make private|Share again/);
      assert.equal(await theirs.browser.evaluate(`document.body.textContent.includes("New private session")`), false);
    } finally {
      await theirs.close(context);
    }
  });
});
