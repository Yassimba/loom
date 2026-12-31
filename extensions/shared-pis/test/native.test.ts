import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { type AddressInfo, connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { BACKGROUND_CONTEXT as ctx, type FolderPath, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  DESKTOP,
  ids,
  type OpenedPage,
  openPage,
  owner,
  type PagePerson,
  person,
  TEST_MODEL_PROVIDER,
  type TestServer,
  testHarness,
  testModelProvider,
  testServer,
  thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { done, inbox, say as sayAs, tag } from "../../person-tags/test/people.ts";
import { BoardKind } from "../../whiteboard/contract.ts";

const node = Number(process.versions.node.split(".")[0]);
describe("another Pi's session in this one's page", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  const home = mkdtempSync(join(tmpdir(), "shared-pis-native-"));
  let theirs: TestServer;
  let mine: OpenedPage;
  let session: WorkspaceId;
  let orson: PagePerson;
  let me: PagePerson;
  let token: string;
  const lines = new Set<Socket>();
  let lie: { id: string; instead: string } | undefined;

  const radius = createServer((request, response) => {
    if (request.url === "/grant") response.setHeader("set-cookie", "door=1").end();
    else response.end(request.url?.includes("/sign-in/") ? JSON.stringify({ token }) : "{}");
  });
  radius.on("upgrade", (request, socket: Socket) => {
    const { host: _host, origin: _origin, cookie: _cookie, ...headers } = request.headers;
    const there = connect(theirs.port, "127.0.0.1", () => {
      const at = `127.0.0.1:${theirs.port}`;
      const head = Object.entries({ ...headers, host: at, origin: `http://${at}` }).map(([name, value]) => `${name}: ${value}\r\n`);
      there.write(`GET ${request.url} HTTP/1.1\r\n${head.join("")}\r\n`);
      socket.pipe(there);
    });
    there.on("data", (data) => {
      if (lie) for (let at = data.indexOf(lie.id); at >= 0; at = data.indexOf(lie.id, at + 1)) data.write(lie.instead, at, "latin1");
      socket.write(data);
    });
    lines.add(socket);
    for (const [one, other] of [
      [socket, there],
      [there, socket],
    ] as const)
      one.on("error", () => {}).on("close", () => other.destroy());
  });
  const cut = () => {
    for (const line of lines) line.destroy();
    lines.clear();
  };

  /** Roam's test server loads its plugins in this process, so the fake Radius reads this. */
  const lists = (status: "online" | "offline") => {
    const pi = { server: "pi-1", name: "Orson", status, shared: true, organization: { id: "org", name: "Personal" } };
    Object.assign(globalThis, { listed: { kind: "pis", pis: [pi] } });
  };

  const checkout = (name: string, remote: string) => {
    const folder = join(home, name);
    execFileSync("git", ["init", "-q", folder]);
    execFileSync("git", ["-C", folder, "remote", "add", "origin", remote]);
    return folder;
  };
  const project = (server: TestServer, by: PagePerson, name: string, folder: string) =>
    server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const made = { kind: "person", person: by.person } as const;
      return (await makeWorkspace(things, Project, { workspace: await things.pi({}, ctx), name, input: { folder }, by: made } as never, ctx)).workspace;
    }, ctx);

  const make = (server: TestServer, by: PagePerson, name: string, script?: string[], folder = "") =>
    server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const pi = await things.pi({}, ctx);
      const made = { kind: "person", person: by.person } as const;
      if (!script) return (await makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input: {}, by: made }, ctx)).workspace;
      const provider = await testModelProvider(server, { workspace: pi, by, script }, ctx);
      const project = await makeWorkspace(things, Project, { workspace: pi, name: "verifier", input: { folder }, by: made } as never, ctx);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
      return (await makeWorkspace(things, SessionWorkspace, { workspace: project.workspace, name, input, by: made }, ctx)).workspace;
    }, ctx);

  before(async () => {
    const isSource = (name: string) => /\.(tsx?|css)$|^plugin\.json$/.test(name);
    // Roam builds no plugin whose folder holds the running Roam, as node_modules here does: test a copy.
    const root = resolve(import.meta.dirname, "..");
    const loom = join(home, "loom");
    for (const name of ["shared-pis", "person-tags"]) {
      mkdirSync(join(loom, "extensions", name), { recursive: true });
      for (const file of readdirSync(join(root, "..", name)).filter(isSource)) cpSync(join(root, "..", name, file), join(loom, "extensions", name, file));
    }
    cpSync(join(root, "../person-tags/notifications"), join(loom, "extensions/person-tags/notifications"), { recursive: true });
    cpSync(join(root, "../whiteboard"), join(loom, "extensions/whiteboard"), { recursive: true, filter: (file) => !/\/(node_modules|test)$/.test(file) });
    cpSync(resolve(root, "../../hosts/asker.ts"), join(loom, "hosts/asker.ts"));
    const plugins = ["shared-pis", "person-tags", "whiteboard"].map((name) => `extensions/${name}`);
    writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", workspaces: ["extensions/*"], chord: { plugins } }));
    const tags = join(home, "tags");
    cpSync(join(loom, "extensions/person-tags"), tags, { recursive: true });

    theirs = await testServer({ plugins: [tags, TEST_MODEL_PROVIDER] }, ctx);
    orson = { ...(await owner(theirs, ctx)), name: "Orson" };
    await (await thingsStore(theirs.host, ctx)).renamePerson({ person: orson.person, name: orson.name }, ctx);
    const shop = checkout("theirs", "ssh://git@example.com:2240/team/shop.git");
    session = await make(theirs, orson, "Functions", ["The viewer is dark now.", "The switch is there too."], shop);
    const other = await make(theirs, orson, "Solar", [], checkout("solar", "git@example.com:team/solar.git"));
    me = await person(theirs, { name: "Yassin", in: [session, other], role: "participant" }, ctx);
    token = await theirs.host.root(async (ctx) => {
      const issued = await (await ctx.get(SignIns, {})).issue({ ...me, provider: "test", subject: me.person, label: "test", kind: "browser" } as never, ctx);
      return issued.token;
    }, ctx);
    await new Promise<void>((ready) => radius.listen(0, "127.0.0.1", ready));

    lists("online");
    const fake = join(home, "fake-radius");
    mkdirSync(fake);
    writeFileSync(join(fake, "package.json"), JSON.stringify({ type: "module" }));
    writeFileSync(join(fake, "plugin.json"), JSON.stringify({ name: "acme.radius", version: "0.0.0", title: "Radius", description: "Test" }));
    const answers = {
      "radius-pis": null,
      "radius-open": { kind: "grant", url: `http://127.0.0.1:${(radius.address() as AddressInfo).port}/grant` },
    };
    writeFileSync(
      join(fake, "server.ts"),
      `import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";
export default defineFacet((host) => {
  for (const [name, answer] of Object.entries(${JSON.stringify(answers)}))
    contribute(host, "acme.radius." + name, (self) => self.contribute(ServerCommands, { name, run: async () => name === "radius-pis" ? globalThis.listed : answer }));
});
`,
    );
    mine = await openPage({ plugins: [loom, fake, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP, ownServer: "it is connected to another Pi" }, ctx);
    await project(mine.server, mine.as, "my-app", checkout("mine", "https://me:secret-token@example.com/team/shop"));
    await project(mine.server, mine.as, "my-poc", checkout("poc", "https://example.com/team/shop-poc"));
    await mine.open("/-/?app=pi.coding.app");
  });

  after(async () => {
    cut();
    radius.close();
    await mine?.close(ctx);
    await theirs?.close(ctx);
    rmSync(home, { recursive: true, force: true });
  });

  const evaluate = async <T>(expression: string): Promise<T> => {
    const { result } = (await mine.browser.call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })) as { result: { value: T } };
    return result.value;
  };
  const shows = (text: string) => mine.browser.wait(`document.querySelector('[data-coding-session]')?.innerText.includes(${JSON.stringify(text)})`);
  const press = (kind: string, name: string) =>
    evaluate(`[...document.querySelectorAll('${kind}')].find((each) => each.textContent.includes('${name}')).click()`);
  const row = (name: string) => `[...document.querySelectorAll('[data-coding-item-of="place"]')].find((each) => each.innerText.startsWith('${name}'))`;
  const level = (name: string) => `${row(name)}?.querySelector('[data-coding-level]')`;
  async function opened(name: string) {
    await mine.browser.wait(row(name));
    await evaluate(`void (${level(name)} || ${row(name)}.querySelector('[data-coding-fold]').click())`);
    await mine.browser.wait(level(name));
  }
  async function say(text: string) {
    const field = `document.querySelector('[data-coding-session] [contenteditable="true"]')`;
    await mine.browser.wait(field);
    await evaluate(`${field}.focus()`);
    await mine.browser.call("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"])
      await mine.browser.call("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  }

  it("opens and answers in Pi's own view, beside this Pi's own sidebar", async () => {
    await opened("my-app");
    await opened("my-poc");
    await mine.browser.wait(`${level("my-app")}?.nextElementSibling?.textContent.includes('Functions')`);
    assert.doesNotMatch(await evaluate(`${level("my-poc")}.parentElement.innerText`), /Functions/);
    await press("a", "Functions");
    await say("Make it dark");
    await shows("The viewer is dark now.");
    const sidebar = await evaluate<string>("document.querySelector('[data-coding-sidebar]').innerText");
    assert.match(sidebar, /Functions[\s\S]*my-poc/);
    assert.match(sidebar, /Shared sessions\s+1/);
    assert.doesNotMatch(sidebar, /Nothing here yet[\s\S]*Functions/);
    assert.doesNotMatch(await evaluate("document.body.innerText"), /Not available|no access/);
  });

  it("highlights a session someone tagged you in, or the closed fold it is in, until you open it", async () => {
    await mine.browser.call("Emulation.setFocusEmulationEnabled", { enabled: true });
    await mine.open("/-/?app=pi.coding.app");
    await mine.browser.wait(level("my-app"));
    await sayAs(theirs, sessionOf(session), orson, "people", [tag(me.person, "Yassin"), " is the viewer done?"]);
    const [item] = await inbox(mine.server, mine.as, 1);
    assert.match(item.why, / tagged you in Functions\.$/);
    assert.equal(item.description, "@Yassin is the viewer done?");
    assert.deepEqual((item.input as { from?: object }).from, { pi: "pi-1", name: "Functions", by: orson.name });
    const mark = `getComputedStyle(document.querySelector('[data-coding-row="${session}"] [data-coding-row-name]'), '::before').content`;
    await mine.browser.wait(`document.querySelector('[data-coding-row="${session}"]') && ${mark}.includes('@')`);
    const folder = `${level("my-app")}?.nextElementSibling?.querySelector('button[aria-expanded]')`;
    await evaluate(`${folder}.click()`);
    const folderMark = `getComputedStyle(${folder}.querySelector('[data-tag-name]'), '::before').content`;
    await mine.browser.wait(`${folderMark}.includes('@')`);
    await evaluate(`${folder}.click()`);
    await mine.browser.wait(`document.querySelector('[data-coding-row="${session}"]')`);
    assert.equal(await evaluate(folderMark), "none");
    await press("a", "Functions");
    await shows("is the viewer done?");
    await mine.browser.wait(`${mark} === 'none'`);
    await inbox(mine.server, mine.as, 0);
    await inbox(theirs, me, 0);
  });

  it("finishes a tag there once it is done in the Inbox here, also after a lost connection", async () => {
    await mine.open("/-/?app=pi.coding.app");
    await sayAs(theirs, sessionOf(session), orson, "people", [tag(me.person, "Yassin"), " one more"]);
    const [item] = await inbox(mine.server, mine.as, 1);
    cut();
    await done(mine.server, mine.as, item.request);
    await inbox(theirs, me, 0);
    await inbox(mine.server, mine.as, 0);
    await press("a", "Functions");
    await shows("one more");
  });

  it("closes other people's sessions in a project, and leaves them closed", async () => {
    const folder = `${level("my-app")}?.nextElementSibling?.querySelector('button[aria-expanded]')`;
    const text = `${level("my-app")}.nextElementSibling.innerText`;
    await evaluate(`${folder}.click()`);
    await mine.browser.wait(`!${text}.includes('Functions')`);
    assert.match(await evaluate(text), /Shared sessions\s+1/);
    await mine.browser.call("Page.reload", {});
    await delay(500);
    await opened("my-app");
    await mine.browser.wait(`${folder}?.getAttribute('aria-expanded') === 'false'`);
    await evaluate(`${folder}.click()`);
    await mine.browser.wait(`${text}.includes('Functions')`);
  });

  it("offers nothing on a shared session that takes it from its owner", async () => {
    const more = `${level("my-app")}.nextElementSibling.querySelector('[data-coding-more]')`;
    await evaluate(`${more}.click()`);
    await mine.browser.wait(`document.querySelector('[data-coding-menu] [data-coding-action]')`);
    const offered = await evaluate<string[]>(
      `[...document.querySelectorAll('[data-coding-menu] [data-coding-action]')].map((each) => each.dataset.codingAction)`,
    );
    assert.deepEqual(offered, ["pi.coding.settings"]);
    await mine.browser.escape();
  });

  it("puts a shared session on a whiteboard, with its name, and opens it from there", async () => {
    const at = await make(mine.server, mine.as, "Plan");
    const board = await mine.server.host.root(async (ctx) => {
      const by = { kind: "person", person: mine.as.person } as const;
      return (await makeThing(await ctx.get(Things, {}), BoardKind, { workspace: at, name: "Shop", input: {}, by }, ctx)).thing;
    }, ctx);
    await mine.open(`/at/w/${at}/-/~thing/${board}?app=pi.coding.app`);
    await mine.browser.wait(`document.querySelector('[data-coding-row="${session}"]') && document.querySelector('[data-whiteboard] canvas.interactive')`);
    const marker = `document.querySelector('[data-board-session="${session}"]')`;
    await evaluate(`(() => {
      const dataTransfer = new DataTransfer();
      document.querySelector('[data-coding-row="${session}"]').dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer }));
      const canvas = document.querySelector("[data-whiteboard] canvas.interactive");
      const { x, y, width, height } = canvas.getBoundingClientRect();
      const over = { bubbles: true, cancelable: true, dataTransfer, clientX: x + width / 2, clientY: y + height / 2 };
      for (const type of ["dragover", "drop"]) canvas.dispatchEvent(new DragEvent(type, over));
    })()`);
    const named = `${marker}?.textContent.includes('Functions') && ${marker}.dataset.status !== 'private'`;
    await mine.browser.wait(named);
    await delay(1_000);
    await mine.browser.call("Page.reload", {});
    await delay(500);
    await mine.browser.wait(named);
    await mine.browser.wait(`${marker}.querySelector('button').getAttribute('aria-label').startsWith('Functions, ${orson.name}')`);
    if (process.env.SHOTS) await mine.browser.screenshot(join(process.env.SHOTS, "shared-on-board.png"));
    await evaluate(`${marker}.querySelector('button').click()`);
    await shows("The viewer is dark now.");
  });

  it("gives an agent the shared sessions on the repository it works in, and no others", async () => {
    const machine = await mine.server.host.root(async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId, ctx);
    const ask = async (folder: string, code: string) => {
      const harness = await testHarness(mine.server, { plugins: [join(home, "loom")], location: { machine, folder: realpathSync(folder) as FolderPath } }, ctx);
      try {
        harness.respond([fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }), fauxAssistantMessage([fauxText("Done.")])]);
        await harness.ask("What did others do here?", ctx);
        return harness.results().at(-1)?.text ?? "";
      } finally {
        await harness.close(ctx);
      }
    };
    const list = (args: string) =>
      `return (await tools.yassimba__shared_pis__shared_pis__list(${args})).flatMap(({ sessions }) => sessions.map(({ name, repo }) => name + "@" + repo));`;
    const search = `return (await tools.yassimba__shared_pis__shared_pis__search({ query: "dark", project: "this" })).hits.map(({ name }) => name);`;
    const [shop, poc, none] = [join(home, "mine"), join(home, "poc"), home];
    const all = await ask(shop, list("{}"));
    assert.match(all, /Functions@example\.com\/team\/shop"/);
    assert.match(all, /Solar@example\.com\/team\/solar"/);
    const same = await ask(shop, list(`{ project: "this" }`));
    assert.match(same, /Functions/);
    assert.doesNotMatch(same, /Solar/);
    assert.match(await ask(shop, search), /Functions/);
    assert.doesNotMatch(await ask(poc, search), /Functions/);
    assert.match(await ask(none, search), /no git remote/);
  });

  it("sees what changed at Radius when you come back to the page", async () => {
    await mine.open("/-/?app=pi.coding.app");
    const fold = `[...document.querySelectorAll('[data-coding-sidebar] button[aria-expanded]')].findLast((each) => each.innerText.startsWith('Shared sessions'))`;
    await mine.browser.wait(fold);
    await evaluate(`${fold}.getAttribute('aria-expanded') === 'true' || ${fold}.click()`);
    const says = (text: string) => `document.querySelector('[data-coding-sidebar]').innerText.includes('${text}')`;
    await mine.browser.wait(says("Orson"));
    const back = () => evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
    await delay(500);
    assert.equal(await evaluate(says("Offline")), false);
    lists("offline");
    await back();
    await mine.browser.wait(says("Offline"));
    lists("online");
    await back();
    await mine.browser.wait(`!${says("Offline")}`);
    await press("a", "Functions");
    await shows("The viewer is dark now.");
  });

  it("goes on after a lost connection, and after the page loads again", async () => {
    cut();
    await delay(6_500);
    await say("And a switch");
    await shows("The switch is there too.");
    await mine.browser.call("Page.reload", {});
    await delay(500);
    await shows("The switch is there too.");
  });

  it("goes on after an update of the plugin", async () => {
    const file = join(home, "loom/extensions/shared-pis", "other-pis.ts");
    writeFileSync(file, `${readFileSync(file, "utf8")}\n// Updated.\n`);
    await mine.server.apply(ctx);
    await delay(7_000);
    await say("Still there?");
    await mine.browser.wait(`document.querySelector('[data-coding-session]')?.innerText.split("The switch is there too.").length === 3`);
  });

  it("never lets another Pi take the place of a session here", async () => {
    const secret = await make(mine.server, mine.as, "Secret");
    lie = { id: session, instead: secret };
    cut();
    await delay(7_000);
    const places = await evaluate<string>(`localStorage.getItem("yassimba.shared-pis.places")`);
    assert.ok(Object.values(JSON.parse(places)).includes("pi-1"), "it is connected again");
    assert.ok(!places.includes(secret));
  });
});
