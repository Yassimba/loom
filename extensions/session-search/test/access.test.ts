// Searches what a real Pi Roam saved, so a change of its format or its access rules fails here.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { BACKGROUND_CONTEXT as ctx, PI_WORKSPACE, uuidv7, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
  builtInPlugin,
  type PagePerson,
  person,
  TEST_MODEL_PROVIDER,
  type TestHarness,
  type TestServer,
  testHarness,
  testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const loom = mkdtempSync(join(tmpdir(), "session-search-"));
const root = resolve(import.meta.dirname, "../../..");
for (const path of ["hosts/asker.ts", "extensions/session-search"]) cpSync(join(root, path), join(loom, path), { recursive: true });
writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", chord: { plugins: ["extensions/*"] } }));
// Stands in for the search by meaning: asked for "anything", it finds every message of the sessions it may search.
const meaning = join(loom, "extensions/meaning");
mkdirSync(meaning);
writeFileSync(join(meaning, "plugin.json"), JSON.stringify({ name: "acme.meaning", version: "0.0.0", title: "Meaning", description: "Test" }));
writeFileSync(
  join(meaning, "server.ts"),
  `import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { ByMeaning } from "../session-search/contract.server.ts";
export default defineFacet((host) => {
  contribute(host, "acme.meaning.finder", (self) => {
    self.contribute(ByMeaning, async ({ queries, sessions }) => {
      if (queries[0] === "broken") throw new Error("broken");
      if (queries[0] !== "anything") return [];
      return sessions.flatMap((session) => Array.from({ length: 20 }, (_, entry) => ({ session, entry, start: 0 })));
    });
  });
});
`,
);

const node = Number(process.versions.node.split(".")[0]);
describe("searching the sessions of a Pi", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let server: TestServer;
  let old: TestHarness;
  let now: TestHarness;
  let shared: TestHarness;
  let rob: PagePerson;
  before(async () => {
    server = await testServer({ plugins: [loom, TEST_MODEL_PROVIDER] }, ctx);
    old = await testHarness(server, { plugins: [builtInPlugin("search")] }, ctx);
    now = await testHarness(server, { plugins: [loom, builtInPlugin("search")] }, ctx);
    shared = await testHarness(server, { plugins: [builtInPlugin("search")] }, ctx);
    rob = await person(server, { name: "Rob", in: [now.workspace, shared.workspace], role: "participant" }, ctx);
    shared.respond([fauxAssistantMessage([fauxText("我们选择了铝合金电缆")])]);
    await shared.ask("Hello", ctx);
    old.respond([fauxAssistantMessage([fauxText("We picked aluminium.")])]);
    await old.ask("Which cable do we use?", ctx);
  });
  after(async () => {
    try {
      await now?.close(ctx);
      await old?.close(ctx);
      await shared?.close(ctx);
    } finally {
      await server?.close(ctx);
      rmSync(loom, { recursive: true, force: true });
    }
  });

  async function search(author?: InputAuthor, queries = ["cable material", "aluminium or copper"]) {
    now.respond([fauxAssistantMessage([fauxToolCall("search_sessions", { queries })], { stopReason: "toolUse" }), fauxAssistantMessage([fauxText("Done.")])]);
    if (author) {
      const open = await now.harness(ctx);
      const sent = await open.submit(undefined, { text: "Which cable material did we pick?", requestId: uuidv7(), author }, ctx);
      await (await open.durable.submission(sent, ctx))?.wait(ctx);
    } else await now.ask("Which cable material did we pick?", ctx);
    return now.results().at(-1)?.text ?? "";
  }

  test("finds an earlier session, and not the one that asks", async () => {
    let answer = "";
    // Pi Roam saves a message a moment after it was said.
    for (let tries = 0; tries < 50 && !answer.includes("aluminium"); tries++) {
      await delay(100);
      answer = await search();
    }
    const { matches } = JSON.parse(answer);
    assert.deepEqual(matches.map(({ role, text, question }: Record<string, string>) => [role, text, question]).toSorted(), [
      ["assistant", "We picked aluminium.", "Which cable do we use?"],
      ["user", "Which cable do we use?", undefined],
    ]);
    assert.ok(matches.every(({ session, name }: Record<string, string>) => session === old.workspace && name));
  });

  test("finds nothing for someone who can't open that session", async () => {
    assert.deepEqual(JSON.parse(await search({ kind: "person", person: rob.person, name: "Rob" })), { matches: [] });
  });

  test("finds a session shared with them, in Chinese too", async () => {
    const answer = await search({ kind: "person", person: rob.person, name: "Rob" }, ["铝合金", "aluminium"]);
    assert.deepEqual(
      JSON.parse(answer).matches.map(({ session }: { session: string }) => session),
      [shared.workspace],
    );
  });

  test("what is found by meaning counts too, but only from sessions the person may open", async () => {
    const found = async (author?: InputAuthor) => [
      ...new Set(JSON.parse(await search(author, ["anything"])).matches.map(({ session }: { session: string }) => session)),
    ];
    assert.deepEqual((await found()).toSorted(), [old.workspace, shared.workspace].toSorted());
    assert.deepEqual(await found({ kind: "person", person: rob.person, name: "Rob" }), [shared.workspace]);
  });

  test("searches by words alone when the search by meaning fails", async () => {
    const [match] = JSON.parse(await search(undefined, ["broken", "aluminium"])).matches;
    assert.equal(match?.session, old.workspace);
  });

  test("a subagent's report can't borrow a person's access", async () => {
    const answer = await search({ kind: "conversation", conversation: "2" as ConversationKey, name: "helper" });
    assert.match(answer, /only while you answer a person's message/);
  });

  test("finds an archived session for the owner, who may restore it, and for nobody else", async () => {
    await server.host.root(async (root) => {
      const pi = await root.get(Workspace, { workspace: PI_WORKSPACE });
      await withTicks(pi, "move")?.archiveWorkspace({ workspace: shared.workspace, archived: true }, root);
      pi.release();
    }, ctx);
    const [match] = JSON.parse(await search(undefined, ["铝合金"])).matches;
    assert.deepEqual([match?.session, match?.archived, match?.name], [shared.workspace, true, undefined]);
    assert.deepEqual(JSON.parse(await search({ kind: "person", person: rob.person, name: "Rob" }, ["铝合金"])), { matches: [] });
  });
});
