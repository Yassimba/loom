import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { BACKGROUND_CONTEXT as ctx, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { owner, person, TEST_MODEL_PROVIDER, type TestHarness, type TestServer, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { SharedPis } from "../contract.ts";

// Roam builds no plugin whose folder holds the running Roam, as node_modules here does: test a copy.
const home = mkdtempSync(join(tmpdir(), "shared-pis-"));
const loom = join(home, "loom");
const plugin = join(loom, "extensions/shared-pis");
const radius = join(home, "fake-radius");
const root = resolve(import.meta.dirname, "..");
mkdirSync(plugin, { recursive: true });
cpSync(resolve(root, "../../hosts/asker.ts"), join(loom, "hosts/asker.ts"));
cpSync(resolve(import.meta.dirname, "../../person-tags"), join(loom, "extensions/person-tags"), {
  recursive: true,
});
mkdirSync(radius);
for (const file of readdirSync(root).filter((name) => /\.(tsx?|css)$|^plugin\.json$/.test(name))) cpSync(join(root, file), join(plugin, file));
writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", chord: { plugins: ["extensions/shared-pis"] } }));
writeFileSync(join(radius, "package.json"), JSON.stringify({ type: "module" }));
const asked: string[] = [];
const broken = createServer((request, response) => {
  asked.push(`${request.method} ${request.url}`);
  if (request.url === "/grant") response.setHeader("set-cookie", "door=1; Path=/").end();
  else if (request.url?.includes("/sign-in/")) response.end(JSON.stringify({ token: "token" }));
  else response.writeHead(asked.filter((line) => line.includes("sign-out")).length === 1 ? 503 : 200).end();
});
await new Promise<void>((ready) => broken.listen(0, "127.0.0.1", ready));
broken.unref();
const grant = `http://127.0.0.1:${(broken.address() as AddressInfo).port}/grant`;

writeFileSync(join(radius, "plugin.json"), JSON.stringify({ name: "acme.radius", version: "0.0.0", title: "Radius", description: "Test" }));
writeFileSync(
  join(radius, "server.ts"),
  `import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";
import { RadiusAccess } from "@earendil-works/pi-roam/v1/server/radius";
const organization = { id: "org", name: "Personal" };
const pis = (globalThis.radiusPis = [
  { server: "pi-1", name: "Orson", status: "offline", shared: true, organization },
  { server: "pi-2", name: "Broken", status: "online", shared: true, organization },
]);
let signedIn = false;
const commands = {
  "radius-pis": async () => (await globalThis.radiusStalls, signedIn ? { kind: "pis", pis } : { kind: "signedOut" }),
  "radius-open": () => ({ kind: "grant", url: "${grant}" }),
};
export default defineFacet((host) => {
  for (const [name, answer] of Object.entries(commands))
    contribute(host, "acme.radius." + name, (self) => self.contribute(ServerCommands, { name, run: async () => answer() }));
  contribute(host, "acme.radius.access", (self) => {
    const access = self.writable(undefined);
    self.contribute(RadiusAccess, access);
    self.onLive(async () => {
      setTimeout(() => {
        signedIn = true;
        access.set({ gateway: "http://127.0.0.1:1", principal: "me", organization: "org", token: async () => "token" });
      }, 500);
    });
  });
});
`,
);

/** Roam's test server loads its plugins in this process, so the fake Radius shares these. */
const fake = globalThis as unknown as { radiusPis: object[]; radiusStalls?: Promise<void> };

const node = Number(process.versions.node.split(".")[0]);
describe("who may read the shared Pis", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let server: TestServer;
  let harness: TestHarness;
  before(async () => {
    server = await testServer({ plugins: [loom, radius, TEST_MODEL_PROVIDER] }, ctx);
    harness = await testHarness(server, { plugins: [loom] }, ctx);
  });
  after(async () => {
    try {
      await harness?.close(ctx);
    } finally {
      await server?.close(ctx);
      broken.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  const list = "return await tools.yassimba__shared_pis__shared_pis__list({});";
  const script = () => [fauxAssistantMessage([fauxToolCall("codemode", { code: list })], { stopReason: "toolUse" }), fauxAssistantMessage([fauxText("Done.")])];
  const answer = () => harness.results().at(-1)?.text ?? "";

  async function askAs(author: InputAuthor) {
    harness.respond(script());
    const open = await harness.harness(ctx);
    const sent = await open.submit(undefined, { text: "List them.", requestId: uuidv7(), author }, ctx);
    await (await open.durable.submission(sent, ctx))?.wait(ctx);
    return answer();
  }

  test("the shared Pis are found as soon as Radius has signed in", async () => {
    for (let i = 0; !asked.length && i < 50; i++) await delay(100);
    assert.equal(asked[0], "GET /grant");
  });

  test("the owner's agent lists the shared Pis", async () => {
    harness.respond(script());
    await harness.ask("List them.", ctx);
    assert.match(answer(), /Orson/);
  });

  test("someone else's message gets nothing, also right after the owner's", async () => {
    const rob = await person(server, { name: "Rob", in: [harness.workspace], role: "participant" }, ctx);
    const text = await askAs({ kind: "person", person: rob.person, name: "Rob" });
    assert.match(text, /Only this Pi's owner/);
    assert.doesNotMatch(text, /Orson/);
  });

  test("a subagent can't borrow the owner's access, as others can tell it what to say", async () => {
    harness.respond(script());
    await harness.ask("List them.", ctx);
    assert.match(answer(), /Orson/);
    const text = await askAs({ kind: "conversation", conversation: "2" as ConversationKey, name: "helper" });
    assert.match(text, /only while you answer a message/);
    assert.doesNotMatch(text, /Orson/);
  });

  test("a sign-in that could not be ended is used again, not left behind", async () => {
    const count = (part: string) => asked.filter((line) => line.includes(part)).length;
    for (let i = 0; count("sign-out") < 2 && i < 150; i++) await delay(100);
    assert.deepEqual([count("sign-in"), count("sign-out")], [1, 2]);
  });

  test("a Pi that failed is tried again at once when its owner comes back to the page", async () => {
    const tries = () => asked.filter((line) => line === "GET /grant").length;
    const page = await (await server.client(await owner(server, ctx), ctx)).get(SharedPis, {}, ctx);
    await until(page.pis, (pis) => pis.some(({ owner, status }) => owner === "Broken" && status === "failed"), ctx);
    await delay(300);
    const before = tries();
    await page.look(ctx);
    await delay(300);
    assert.equal(tries(), before + 1);
    page.release();
  });

  test("an agent's list has a Pi that was shared just now", async () => {
    fake.radiusPis.push({ ...fake.radiusPis[0], server: "pi-3", name: "Rob" });
    harness.respond(script());
    await harness.ask("List them.", ctx);
    assert.match(answer(), /Rob/);
  });

  test("an agent gets the list that is known when Radius doesn't answer", async () => {
    const stall = Promise.withResolvers<void>();
    fake.radiusStalls = stall.promise;
    const from = Date.now();
    harness.respond(script());
    await harness.ask("List them.", ctx);
    assert.match(answer(), /Rob/);
    assert.ok(Date.now() - from < 10_000);
    stall.resolve();
  });
});
