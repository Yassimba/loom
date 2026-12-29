// A session of one Pi in the page of another: two real Pis, with only Radius between them made up.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { type AddressInfo, connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { BACKGROUND_CONTEXT as ctx, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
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
  testModelProvider,
  testServer,
} from "@earendil-works/pi-roam/v1/testing";

const node = Number(process.versions.node.split(".")[0]);
describe("another Pi's session in this one's page", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  const home = mkdtempSync(join(tmpdir(), "shared-pis-native-"));
  let theirs: TestServer;
  let mine: OpenedPage;
  let session: WorkspaceId;
  let token: string;
  const lines = new Set<Socket>();
  /** What the other Pi says instead of an id, once it lies. */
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

  const make = (server: TestServer, by: PagePerson, name: string, script?: string[]) =>
    server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const pi = await things.pi({}, ctx);
      const made = { kind: "person", person: by.person } as const;
      if (!script) return (await makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input: {}, by: made }, ctx)).workspace;
      const provider = await testModelProvider(server, { workspace: pi, by, script }, ctx);
      const project = await makeWorkspace(things, Project, { workspace: pi, name: "verifier", input: { folder: home }, by: made } as never, ctx);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
      return (await makeWorkspace(things, SessionWorkspace, { workspace: project.workspace, name, input, by: made }, ctx)).workspace;
    }, ctx);

  before(async () => {
    theirs = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, ctx);
    session = await make(theirs, await owner(theirs, ctx), "Functions", ["The viewer is dark now.", "The switch is there too."]);
    const me = await person(theirs, { name: "Yassin", in: [session], role: "participant" }, ctx);
    token = await theirs.host.root(async (ctx) => {
      const issued = await (await ctx.get(SignIns, {})).issue({ ...me, provider: "test", subject: me.person, label: "test", kind: "browser" } as never, ctx);
      return issued.token;
    }, ctx);
    await new Promise<void>((ready) => radius.listen(0, "127.0.0.1", ready));

    // Roam builds no plugin whose folder holds the running Roam, as node_modules here does: test a copy.
    const root = resolve(import.meta.dirname, "..");
    const loom = join(home, "loom");
    const plugin = join(loom, "extensions/shared-pis");
    const fake = join(home, "fake-radius");
    mkdirSync(plugin, { recursive: true });
    mkdirSync(fake);
    cpSync(resolve(root, "../../hosts/asker.ts"), join(loom, "hosts/asker.ts"));
    writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", chord: { plugins: ["extensions/shared-pis"] } }));
    writeFileSync(join(fake, "package.json"), JSON.stringify({ type: "module" }));
    for (const file of readdirSync(root).filter((name) => /\.(tsx?|css)$|^plugin\.json$/.test(name))) cpSync(join(root, file), join(plugin, file));
    writeFileSync(join(fake, "plugin.json"), JSON.stringify({ name: "acme.radius", version: "0.0.0", title: "Radius", description: "Test" }));
    const answers = {
      "radius-pis": { kind: "pis", pis: [{ server: "pi-1", name: "Orson", status: "online", shared: true, organization: { id: "org", name: "Personal" } }] },
      "radius-open": { kind: "grant", url: `http://127.0.0.1:${(radius.address() as AddressInfo).port}/grant` },
    };
    writeFileSync(
      join(fake, "server.ts"),
      `import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";
export default defineFacet((host) => {
  for (const [name, answer] of Object.entries(${JSON.stringify(answers)}))
    contribute(host, "acme.radius." + name, (self) => self.contribute(ServerCommands, { name, run: async () => answer }));
});
`,
    );
    mine = await openPage({ plugins: [loom, fake, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP, ownServer: "it is connected to another Pi" }, ctx);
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
  async function say(text: string) {
    const field = `document.querySelector('[data-coding-session] [contenteditable="true"]')`;
    await mine.browser.wait(field);
    await evaluate(`${field}.focus()`);
    await mine.browser.call("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"])
      await mine.browser.call("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  }

  it("opens and answers in Pi's own view, beside this Pi's own sidebar", async () => {
    await mine.browser.wait(`[...document.querySelectorAll('button')].some((each) => each.textContent.startsWith('Shared sessions'))`);
    await press("button", "Shared sessions");
    await mine.browser.wait(`[...document.querySelectorAll('a')].some((each) => each.textContent.includes('Functions'))`);
    await press("a", "Functions");
    await say("Make it dark");
    await shows("The viewer is dark now.");
    assert.match(await evaluate("document.querySelector('[data-coding-sidebar]').innerText"), /Shared sessions/);
    assert.doesNotMatch(await evaluate("document.body.innerText"), /Not available|no access/);
  });

  it("goes on after a lost connection, and after the page loads again", async () => {
    cut();
    // The first new attempt comes after a second, and the other Pi's list after five.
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
