import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  type Ctx,
  BACKGROUND_CONTEXT as context,
  idOf,
  type PersonId,
  type PiRoamPrincipal,
  Request,
  type RequestId,
  RequestInbox,
  type SessionId,
  sessionOf,
  type ThingId,
  ThingsList,
  until,
  uuidv7,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { PartyMention } from "@earendil-works/pi-roam/v1/mentions";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  DESKTOP,
  ids,
  owner as machineOwner,
  type OpenedPage,
  openPage,
  type PagePerson,
  person,
  TEST_MODEL_PROVIDER,
  type TestServer,
  testModelProvider,
  within,
} from "@earendil-works/pi-roam/v1/testing";

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy with only the tags.
const plugin = mkdtempSync(join(tmpdir(), "loom-tags-"));
const root = resolve(import.meta.dirname, "../../..");
for (const path of ["plugin.ts", "extensions/person-tags"]) cpSync(join(root, path), join(plugin, path), { recursive: true });
writeFileSync(
  join(plugin, "plugin.json"),
  JSON.stringify({ name: "yassimba.loom", version: "0.0.0", title: "Loom", description: "Tags", requires: ["pi.coding", "pi.mentions", "pi.sessions"] }),
);
writeFileSync(join(plugin, "package.json"), JSON.stringify({ type: "module" }));
for (const [file, use] of [
  ["worker.ts", "watchTags"],
  ["server.ts", "serveTags"],
  ["web.tsx", "showTags"],
])
  writeFileSync(
    join(plugin, file),
    `import { defineFacet } from "@earendil-works/pi-roam/v1";\nimport { ${use} } from "./extensions/person-tags/${file}";\nexport default defineFacet(${use});\n`,
  );

// A tag of the owner calls `osascript`: this one checks the script and writes the popup down instead of showing it.
const bin = mkdtempSync(join(tmpdir(), "loom-tags-bin-"));
const popups = join(bin, "popups");
// It reads its options as the real one does: up to "--" or the first word that is no option.
writeFileSync(
  join(bin, "osascript"),
  `#!/bin/sh
set -- "$@" "" ""
script=
while [ "$1" = -e ]; do script="$script$2
"; shift 2; done
[ "$1" = -- ] && shift
/usr/bin/osacompile -o '${bin}/popup.scpt' -e "$script" || exit 1
printf '%s | %s\\n' "$1" "$2" >> '${popups}'
`,
);
chmodSync(join(bin, "osascript"), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;

let page: OpenedPage;
let t: TestServer;
let yassin: PagePerson;
let anna: PagePerson;
let ben: PagePerson;
let stranger: PagePerson;
let session: SessionId;

const node = Number(process.versions.node.split(".")[0]);
describe("tags", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  before(async () => {
    page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: machineOwner, viewport: DESKTOP }, context);
    t = page.server;
    yassin = page.as;
    session = await t.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const pi = await things.pi({}, ctx);
      const provider = await testModelProvider(t, { workspace: pi, by: yassin, script: ["Hi.", "Hi.", "Hi.", "Hi."] }, context);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
      const by = { kind: "person", person: yassin.person } as const;
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Launch", input, by }, ctx)).workspace);
    }, context);
    anna = await person(t, { name: "Anna", in: [session], role: "participant" }, context);
    ben = await person(t, { name: "Ben", in: [session], role: "viewer" }, context);
    stranger = await person(t, { name: "Sam" }, context);
  });

  after(async () => {
    await page?.close(context);
    for (const dir of [plugin, bin]) rmSync(dir, { recursive: true, force: true });
  });

  it("puts a tag in the Inbox of the person it names, until they press Done", async () => {
    await say(anna, "agent", [tag(yassin.person, "Yassin"), " can you check this?"]);
    const [item] = await inbox(yassin, 1);
    assert.equal(item.description, "@Yassin can you check this?");
    assert.equal(item.asker, "Anna");
    await done(yassin, item.request);
    assert.equal((await inbox(yassin, 0)).length, 0);
  });

  it("puts a tag from chat between people there too", async () => {
    await say(yassin, "people", ["lunch, ", tag(anna.person, "Anna"), "?", " really".repeat(50)]);
    const [item] = await inbox(anna, 1);
    assert.match(item.description, /^lunch, @Anna\? really .{170,180}…$/);
    await done(anna, item.request);
  });

  it("gives each tagged person an item of their own, also beside someone without access", async () => {
    await say(anna, "people", [tag(stranger.person, "Sam"), tag(yassin.person, "Yassin"), tag(ben.person, "Ben"), tag(ben.person, "Ben"), " ship it?"]);
    const [item] = await inbox(yassin, 1);
    await done(yassin, item.request);
    const [still] = await inbox(ben, 1);
    await done(ben, still.request);
    assert.equal((await inbox(stranger, 0)).length, 0);
    assert.deepEqual(t.errors, []);
  });

  it("ignores a person who tags themself", async () => {
    await say(yassin, "people", [tag(yassin.person, "Yassin"), " remember the milk"]);
    await say(anna, "people", [tag(yassin.person, "Yassin"), " later"]);
    const [item, ...more] = await inbox(yassin, 1);
    assert.equal(item.description, "@Yassin later");
    assert.deepEqual(more, []);
    await done(yassin, item.request);
  });

  it("shows the owner of this Mac a popup, and nobody else", { skip: process.platform !== "darwin" }, async () => {
    await say(yassin, "people", [tag(anna.person, "Anna"), " hi"]);
    await say(anna, "people", [tag(yassin.person, "Yassin"), ' "quoted" & $(done)']);
    const [item] = await inbox(yassin, 1);
    await done(yassin, item.request);
    const shown = () => (existsSync(popups) ? readFileSync(popups, "utf8").split("\n") : []);
    while (!shown().includes('Anna tagged you | @Yassin "quoted" & $(done)')) await delay(20);
    assert.ok(!shown().some((line) => line.startsWith("Yassin tagged you")));
  });

  it("never runs a name as code, and delivers the other tags of a message no popup can show", { skip: process.platform !== "darwin" }, async () => {
    const mallory = await person(t, { name: "-e beep", in: [session], role: "participant" }, context);
    await say(mallory, "people", [tag(yassin.person, "Yassin"), tag(ben.person, "Ben"), " a\0b"]);
    for (const who of [yassin, ben]) {
      const [item] = await inbox(who, 1);
      await done(who, item.request);
    }
    while (!readFileSync(popups, "utf8").includes("-e beep tagged you | @Yassin@Ben ab\n")) await delay(20);
  });

  it("notifies someone with Roam open on Windows, once they turned that on", async () => {
    const { browser } = page;
    const run = (expression: string) => browser.call("Runtime.evaluate", { expression, userGesture: true });
    await browser.call("Emulation.setUserAgentOverride", { userAgent: "Windows", platform: "Win32" });
    // Headless Chrome shows no notifications: stand in for the browser's own, which starts out undecided.
    await browser.call("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.shown = []; window.Notification = class {
        static permission = "default";
        static async requestPermission() { return (this.permission = "granted"); }
        constructor(title, { body }) { this.text = title + " | " + body; window.shown.push(this); }
      };`,
    });
    const press = async (text: string) => {
      const button = `[...document.querySelectorAll("main button")].find((each) => each.textContent.includes(${JSON.stringify(text)}))`;
      await browser.wait(button);
      await run(`${button}.click()`);
    };

    await say(anna, "people", [tag(yassin.person, "Yassin"), " first"]);
    const [first] = await inbox(yassin, 1);
    await page.open(`/-/~inbox/${first.request}?app=pi.coding.app`);
    await press("Turn on notifications");
    await browser.wait(`!document.body.textContent.includes("Turn on notifications")`);
    await press("Done");
    await inbox(yassin, 0);

    await say(anna, "people", [tag(yassin.person, "Yassin"), " second"]);
    await browser.wait(`window.shown.length > 0`);
    await browser.wait(`window.shown.length === 1 && window.shown[0].text === "Anna tagged you | @Yassin second"`);
    const [second] = await inbox(yassin, 1);
    await run("window.shown[0].onclick()");
    await browser.wait(`location.pathname.endsWith("/~inbox/${second.request}")`);
    await done(yassin, second.request);

    // The connection drops as the page reads what is new, and comes back.
    await run(`(() => {
      const send = WebSocket.prototype.send;
      WebSocket.prototype.send = function () {
        WebSocket.prototype.send = send;
        window.dropped = true;
        this.close();
      };
    })()`);
    await say(anna, "people", [tag(yassin.person, "Yassin"), " third"]);
    await browser.wait(`window.dropped && window.shown.length === 2 && window.shown[1].text === "Anna tagged you | @Yassin third"`);
  });
});

function done(who: PagePerson, request: RequestId) {
  return as(who, async (ctx) => (await ctx.get(Request, { request })).answer?.({ answer: {} }, ctx));
}

function tag(person: PersonId, label: string) {
  return { kind: "mention", type: PartyMention.name, subject: { kind: "person", person }, label } as const;
}

async function say(who: PagePerson, to: "agent" | "people", parts: (string | ReturnType<typeof tag>)[]) {
  await as(who, async (ctx) => {
    const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
    const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
    const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row) as ThingId });
    const conversation = (await until(agent.main, (key) => key !== null, within("the conversation", ctx))) as ConversationKey;
    const feed = await ctx.get(AgentConversation, { session, conversation });
    await withTicks(feed, "send")?.submit({ parts, whenBusy: "steer", to, requestId: uuidv7() }, ctx);
  });
}

/** What waits in `who`'s Inbox, once it is `count` items. */
function inbox(who: PagePerson, count: number) {
  return as(who, async (ctx) => {
    const held = await ctx.get(RequestInbox, {});
    const watching = await held.revision.watch(ctx);
    try {
      for (;;) {
        const seen = held.revision.value;
        const { rows } = await held.actionablePage({ limit: 10 }, ctx);
        if (rows.length === count) return rows;
        await until(held.revision, (now) => now !== seen, within(`${count} Inbox items`, ctx));
      }
    } finally {
      await watching.stop();
    }
  });
}

async function as<T>(who: PagePerson, run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
  return (await t.client(who, context)).root(run, context);
}
