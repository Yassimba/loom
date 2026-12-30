// A tag in the sidebar of the person it names, in a real page.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, type OpenedPage, openPage, owner, type PagePerson, person, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { inbox, say, tag } from "./people.ts";

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const plugin = mkdtempSync(join(tmpdir(), "loom-tags-page-"));
cpSync(resolve(import.meta.dirname, ".."), plugin, { recursive: true });

const node = Number(process.versions.node.split(".")[0]);
describe("a tag in the sidebar", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  let anna: PagePerson;
  let session: SessionId;
  let other: SessionId;
  let project: WorkspaceId;

  before(async () => {
    page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
    await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const pi = await things.pi({}, ctx);
      const made = await makeWorkspace(things, Project, { workspace: pi, name: "shop", input: { folder: tmpdir() }, by } as never, ctx);
      const make = async (name: string) =>
        sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: made.workspace, name, input: {}, by }, ctx)).workspace);
      project = made.workspace;
      session = await make("Launch");
      other = await make("Other");
    }, context);
    anna = await person(page.server, { name: "Anna", in: [session], role: "participant" }, context);
    await page.open("/-/?app=pi.coding.app");
    await page.browser.call("Emulation.setFocusEmulationEnabled", { enabled: true });
  });

  after(async () => {
    await page?.close(context);
    rmSync(plugin, { recursive: true, force: true });
  });

  const evaluate = async <T>(expression: string) => {
    const { result } = (await page.browser.call("Runtime.evaluate", { expression, returnByValue: true })) as { result: { value: T } };
    return result.value;
  };
  const mark = (id: string) => `getComputedStyle(document.querySelector('[data-coding-row="${id}"] [data-coding-row-name]'), '::before').content`;

  it("highlights the session, or the closed project it is in, until the person opens it", async () => {
    const fold = () => evaluate("document.querySelector('[data-coding-fold]').click()");
    await page.browser.wait("document.querySelector('[data-coding-fold]')");
    await say(page.server, session, anna, "people", [tag(page.as.person, "Yassin"), " can you check this?"]);
    await page.browser.wait(`${mark(project)}.includes('@')`);
    await fold();
    await page.browser.wait(`document.querySelector('[data-coding-row="${session}"]') && ${mark(session)}.includes('@')`);
    assert.equal(await evaluate(mark(project)), "none");
    assert.equal(await evaluate(mark(other)), "none");
    assert.equal((await inbox(page.server, page.as, 1)).length, 1);

    await evaluate(`document.querySelector('[data-coding-row="${session}"]').click()`);
    await page.browser.wait(`${mark(session)} === 'none'`);
    await inbox(page.server, page.as, 0);
  });
});
