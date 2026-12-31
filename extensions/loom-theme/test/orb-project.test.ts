// The orb's color on a real page: that of the chat's project in Threads, and white for a chat outside a project.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { TypedPath } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, DESKTOP, ids, openPage, owner, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { badgeColor, hue } from "../project-color.ts";
import { copyTheme } from "./copy.ts";

const node = Number(process.versions.node.split(".")[0]);
const CHATS = { Alpha: "loom", Bravo: "inner", Charlie: undefined };

it("gives a name the hue that Threads gives it", async () => {
  assert.deepEqual([hue(""), hue("a"), hue("ab")], [0, 97, 225]);
  if (!process.env.THREADS_FOLDER) return;
  const threads = await import(join(process.env.THREADS_FOLDER, "project-badge.ts"));
  for (const name of ["loom", "inner", "Één map 🧵"]) assert.equal(hue(name), threads.hue(name));
});

it("colors the orb as the chat's project", { skip: node < 26 && "Roam needs Node 26" }, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "loom-orb-project-"));
  // A copy of Threads, to try its sidebar too.
  const threads = process.env.THREADS_FOLDER ? [process.env.THREADS_FOLDER] : [];
  const plugins = [copyTheme(folder), ...threads, TEST_MODEL_PROVIDER];
  const page = await openPage({ plugins, as: owner, viewport: DESKTOP, colorScheme: "light" }, context);
  t.after(async () => {
    await page.close(context);
    rmSync(folder, { recursive: true, force: true });
  });
  const { browser, server } = page;
  const paths = await server.host.root(async (ctx) => {
    const things = await ctx.get(Things, {});
    const pi = await things.pi({}, ctx);
    const by = { kind: "person", person: page.as.person } as const;
    const script = Object.keys(CHATS).map(() => callAnswer("bash", { command: "sleep 80" }));
    const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
    const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
    const made: string[] = [];
    for (const [name, project] of Object.entries(CHATS)) {
      let workspace = pi;
      if (project !== undefined) {
        const own = join(folder, project);
        mkdirSync(own);
        workspace = (await makeWorkspace(things, Project, { workspace: pi, name: project, input: { folder: own as TypedPath }, by }, ctx)).workspace;
      }
      made.push(`/at/w/${(await makeWorkspace(things, SessionWorkspace, { workspace, name, input, by }, ctx)).workspace}?app=pi.coding.app`);
    }
    return made;
  }, context);

  /** The strongest color in an orb, and the color it should have. */
  const colors = (orb: string, css: string) =>
    browser.evaluate(`(() => {
      const orb = ${orb};
      if (!orb) return "no orb";
      const { data } = orb.getContext("2d").getImageData(0, 0, orb.width, orb.height);
      const pen = new OffscreenCanvas(1, 1).getContext("2d");
      pen.fillStyle = ${JSON.stringify(css)};
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b] = pen.getImageData(0, 0, 1, 1).data;
      let nearest = Infinity;
      for (let at = 0; at < data.length; at += 4)
        if (data[at + 3] > 150) nearest = Math.min(nearest, Math.hypot(data[at] - r, data[at + 1] - g, data[at + 2] - b));
      return nearest;
    })()`);
  const near = async (orb: string, css: string, what: string) => {
    let off: unknown;
    for (let tries = 0; tries < 40; tries++) {
      off = await colors(orb, css);
      if (typeof off === "number" && off < 45) return;
      await new Promise((done) => setTimeout(done, 100));
    }
    assert.fail(`${what} is ${off} away from ${css}`);
  };
  const LINE = `document.querySelector("[data-transcript-working] [data-loom-orb]")`;
  const row = (name: string) =>
    `[...document.querySelectorAll("[data-coding-rail] [data-loom-orb]")].find((orb) => orb.closest("[data-threads-row], [data-coding-item-of='session']")?.textContent.includes(${JSON.stringify(name)}))`;
  const color = (project: string | undefined, dark: boolean) => (project === undefined ? (dark ? "white" : "black") : badgeColor(project, dark));

  for (const [at, [name, project]] of Object.entries(CHATS).entries()) {
    await page.open(paths[at] ?? "");
    await browser.wait(`document.querySelector("[data-composer-field] [contenteditable]")`);
    await browser.type("[data-composer-field] [contenteditable]", "Solve it");
    await browser.click("[data-composer-send]");
    await browser.wait(LINE);
    await near(LINE, color(project, false), `The line of ${name}`);
  }
  // Without Threads the projects start folded. A click on one also leaves the chat.
  if (threads.length === 0) {
    const press = (of: string, name: string) =>
      browser.evaluate(
        `[...document.querySelectorAll("[data-coding-item-of='${of}'] [data-coding-row]")].find((row) => row.textContent.includes("${name}")).click()`,
      );
    for (const [name, project] of Object.entries(CHATS)) {
      if (project === undefined) continue;
      if (!(await browser.evaluate(`!!${row(name)}`))) await press("place", project);
      await browser.wait(row(name));
    }
    await press("session", "Charlie");
    await browser.wait(LINE);
  }
  for (const scheme of ["light", "dark"] as const) {
    await browser.colorScheme(scheme);
    await new Promise((done) => setTimeout(done, 400)); // Colours fade over.
    if (process.env.THEME_SHOTS) await browser.screenshot(join(process.env.THEME_SHOTS, `orb-project-${threads.length}-${scheme}.png`));
    for (const [name, project] of Object.entries(CHATS)) await near(row(name), color(project, scheme === "dark"), `The row of ${name}`);
    await near(LINE, color(undefined, scheme === "dark"), "The line of Charlie");
  }
  assert.deepEqual(browser.errors, []);
});
