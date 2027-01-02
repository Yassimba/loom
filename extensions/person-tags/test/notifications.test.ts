import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  type Ctx,
  BACKGROUND_CONTEXT as context,
  createHost,
  type PiRoamPrincipal,
  type SessionId,
  sessionOf,
  webSocketLink,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { makeWorkspace, Things, WebSocket } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner, type PagePerson, person, TEST_MODEL_PROVIDER, type TestServer, testModelProvider, testServer } from "@earendil-works/pi-roam/v1/testing";
import { FOREVER, Level, Muted } from "../notifications/choices.ts";
import { Bell, Looking, MyDevices } from "../notifications/contract.ts";
import { notifyCommand } from "../notifications/notify.ts";
import { SIGNED_OUT_SCRIPT } from "../notifications/sign-in.ts";
import { soundId, soundsOn } from "../notifications/sounds.ts";
import { done, inbox, say, tag } from "./people.ts";
import { standInForPushService } from "./push-service.ts";

const HOSTILE = `-e "x" $(id) 'y' <b>&\\n\0`;

describe("the command", () => {
  it("keeps the words apart from options and script", () => {
    const words = HOSTILE.replace("\0", "");
    assert.deepEqual(notifyCommand("darwin", HOSTILE, HOSTILE, "Ping").args.slice(-4), ["--", words, words, "Ping"]);
    const linux = notifyCommand("linux", HOSTILE, HOSTILE, "Mail");
    assert.deepEqual(linux.args.slice(-3), ["--", words, `-e "x" $(id) 'y' &lt;b&gt;&amp;\\\\n`]);
    const windows = notifyCommand("win32", HOSTILE, HOSTILE, "Mail");
    assert.deepEqual(windows.env, { PI_NOTIFY_TITLE: words, PI_NOTIFY_BODY: words, PI_NOTIFY_SOUND: "Mail" });
    assert.deepEqual(windows.args, notifyCommand("win32", "a", "b", "None").args);
  });

  it("asks for the sound, or for none", () => {
    assert.ok(notifyCommand("linux", "a", "b", "Bell").args.includes("--hint=string:sound-name:bell"));
    assert.deepEqual(notifyCommand("linux", "a", "b", "None").args, ["--app-name=Pi Roam", "--", "a", "b"]);
    assert.equal(notifyCommand("darwin", "a", "b", "None").args.at(-1), "");
    assert.equal(notifyCommand("win32", "a", "b", "None").env?.PI_NOTIFY_SOUND, "");
  });
});

const major = Number(process.versions.node.split(".")[0]);
const skip = major < 26 ? "Roam's session workers need Node 26" : process.platform === "win32" && "a stand-in for PowerShell can't be a script";
describe("the owner's Inbox", { skip }, () => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const dir = mkdtempSync(join(tmpdir(), "loom-inbox-"));
  const shown = join(dir, "shown");
  const sounds = join(dir, "sounds");
  const PATH = process.env.PATH;
  const service = standInForPushService();
  let t: TestServer;
  let yassin: PagePerson;
  let anna: PagePerson;
  let session: SessionId;
  let coding: SessionId;

  before(async () => {
    const plugin = join(dir, "person-tags");
    cpSync(resolve(import.meta.dirname, ".."), plugin, { recursive: true });
    for (const program of ["osascript", "notify-send"]) {
      writeFileSync(
        join(dir, program),
        `#!/bin/sh\nfor each; do case $each in --hint=*) tone=\${each##*:};; esac; done\nwhile [ "$1" != -- ]; do shift; done\necho "\${4-$tone}" >> '${sounds}'\nprintf '%s | %s\\n' "$2" "$3" >> '${shown}'\n`,
      );
      chmodSync(join(dir, program), 0o755);
    }
    process.env.PATH = `${dir}:${PATH}`;
    t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
    yassin = await owner(t, context);
    session = await t.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: yassin.person } as const;
      const workspace = await things.pi({}, ctx);
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name: "Launch", input: {}, by }, ctx)).workspace);
    }, context);
    coding = await t.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: yassin.person } as const;
      const workspace = await things.pi({}, ctx);
      const script = Array.from({ length: 12 }, (_, at) => `**Answer** ${at} in \`code\`.`);
      const provider = await testModelProvider(t, { workspace, by: yassin, script }, context);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name: "Fix login", input, by }, ctx)).workspace);
    }, context);
    anna = await person(t, { name: "Anna", in: [session, coding], role: "participant" }, context);
  });

  after(async () => {
    await t?.close(context);
    service.restore();
    process.env.PATH = PATH;
    rmSync(dir, { recursive: true, force: true });
  });

  const lines = () => (existsSync(shown) ? readFileSync(shown, "utf8").trim().split("\n") : []);

  it("notifies the owner once of each new item, and of nobody else's", async () => {
    await say(t, session, yassin, "people", [tag(anna.person, "Anna"), " hi"]);
    await inbox(t, anna, 1);
    await say(t, session, anna, "people", [tag(yassin.person, "Yassin"), " first"]);
    const [first] = await inbox(t, yassin, 1);
    while (lines().length < 1) await delay(20);
    await done(t, yassin, first.request);
    await say(t, session, anna, "people", [tag(yassin.person, "Yassin"), " second"]);
    while (lines().length < 2) await delay(20);
    await delay(300);
    assert.deepEqual(lines(), ["@Yassin first | Anna tagged you.", "@Yassin second | Anna tagged you."]);
    assert.deepEqual(t.errors, []);
  });

  it("lets only the owner turn off the notifications on the computer", async () => {
    const set = (who: PagePerson, on: boolean) =>
      browserOf(who).then((browser) =>
        browser.on(async (ctx) => {
          const mine = await ctx.get(MyDevices, {});
          await mine.setComputer({ on }, ctx);
          return mine.computer.value;
        }),
      );
    await assert.rejects(set(anna, false), /only the owner/);
    const before = lines().length;
    await set(yassin, false);
    await say(t, session, anna, "people", [tag(yassin.person, "Yassin"), " quiet"]);
    await inbox(t, yassin, 2);
    await delay(300);
    assert.equal(lines().length, before);
    await set(yassin, true);
    await say(t, session, anna, "people", [tag(yassin.person, "Yassin"), " loud"]);
    while (lines().length === before) await delay(20);
    assert.deepEqual(lines().slice(before), ["@Yassin loud | Anna tagged you."]);
  });

  it("lets the owner pick the sound, and shows a notification with it", async () => {
    const pick = (who: PagePerson, sound: string) =>
      browserOf(who).then((browser) =>
        browser.on(async (ctx) => {
          const mine = await ctx.get(MyDevices, {});
          await mine.setSound({ sound }, ctx);
          return mine.sound.value;
        }),
      );
    const all = soundsOn(process.platform);
    const last = all.at(-1) as string;
    await assert.rejects(pick(anna, last), /only the owner/);
    await assert.rejects(pick(yassin, "../../x"), /not a sound/);
    assert.deepEqual(await pick(yassin, last), { picked: last, tag: "", all });
    assert.equal(lines().at(-1), "Pi Roam | Your notifications sound like this.");
  });

  it("gives a tag its own sound once the owner picked one", async () => {
    const [, first, second] = soundsOn(process.platform) as [string, string, string];
    const browser = await browserOf(yassin);
    const pickForTags = (sound: string) => browser.on(async (ctx) => (await ctx.get(MyDevices, {})).setTagSound({ sound }, ctx));
    const heard = async (text: string) => {
      const before = lines().length;
      await say(t, session, anna, "people", [tag(yassin.person, "Yassin"), text]);
      while (lines().length === before) await delay(20);
      return readFileSync(sounds, "utf8").trimEnd().split("\n").at(-1);
    };
    await browser.on(async (ctx) => (await ctx.get(MyDevices, {})).setSound({ sound: first }, ctx));
    assert.equal(await heard(" a"), soundId(process.platform, first));
    await pickForTags(second);
    assert.equal(await heard(" b"), soundId(process.platform, second));
    await browser.on(async (ctx) => (await ctx.get(Bell, { session: coding })).press({ on: true }, ctx));
    const before = lines().length;
    await say(t, coding, yassin, "agent", ["zero"]);
    while (lines().length === before) await delay(20);
    assert.equal(readFileSync(sounds, "utf8").trimEnd().split("\n").at(-1), soundId(process.platform, first));
    await pickForTags("");
    assert.equal(await heard(" c"), soundId(process.platform, first));
    await assert.rejects(pickForTags("../../x"), /not a sound/);
  });

  async function browserOf(who: PagePerson) {
    const { person, name } = who;
    const { token, signIn } = await t.host.root(
      async (ctx) => (await ctx.get(SignIns, {})).issue({ person, name, provider: "test", subject: person, label: "Phone", kind: "browser" }, ctx),
      context,
    );
    const on = async <T>(run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => {
      const headers = { authorization: `Bearer ${token}`, origin: `http://127.0.0.1:${t.port}` };
      const page = createHost<PiRoamPrincipal>({ onError: () => {} });
      page.connect(webSocketLink(new WebSocket(`ws://127.0.0.1:${t.port}/chord`, { headers })), { principal: { kind: "server" } }, context);
      try {
        await page.load([], context);
        return await page.root(run, context);
      } finally {
        await page.close(context);
      }
    };
    const signOut = () => t.host.root(async (ctx) => (await ctx.get(SignIns, {})).revoke({ person, signIn }, ctx), context);
    return { on, signOut };
  }
  const waitFor = async (done: () => boolean) => {
    while (!done()) await delay(20);
  };

  it("notifies each browser a person turned on, and no other", async () => {
    const phone = service.browser("annas-phone");
    const other = service.browser("yassins-phone");
    const annas = await browserOf(anna);
    await annas.on(async (ctx) => (await ctx.get(MyDevices, {})).turnOn(phone.address, ctx));
    await (await browserOf(yassin)).on(async (ctx) => (await ctx.get(MyDevices, {})).turnOn(other.address, ctx));
    await say(t, session, yassin, "people", [tag(anna.person, "Anna"), " look"]);
    await waitFor(() => phone.shown().length > 0);
    const [item] = await inbox(t, anna, 2);
    assert.deepEqual(phone.shown(), [
      {
        title: "@Anna look",
        body: "Yassin tagged you.".replace("Yassin", yassin.name),
        navigate: `http://127.0.0.1:${t.port}/-/~inbox/${item.request}?app=pi.coding.app`,
        tag: item.request,
      },
    ]);
    assert.deepEqual(other.shown(), []);

    await annas.on(async (ctx) => {
      const mine = await ctx.get(MyDevices, {});
      await mine.test({}, ctx);
      assert.equal(mine.on.value.length, 1);
    });
    assert.equal(phone.shown().at(-1)?.body, "Notifications work on this device.");
  });

  it("tells of a tag in a session the person looks at, and of a name they only typed", async () => {
    const phone = service.browser("looking");
    const annas = await browserOf(anna);
    await annas.on(async (ctx) => {
      await (await ctx.get(MyDevices, {})).turnOn(phone.address, ctx);
      await ctx.get(Looking, { workspace: session });
      await say(t, session, yassin, "people", ["@anna seen"]);
      await waitFor(() => phone.shown().length > 0);
    });
    await say(t, session, yassin, "people", ["mail me@anna.nl, @nobody"]);
    await say(t, session, yassin, "people", [tag(anna.person, "Anna"), " unseen"]);
    await waitFor(() => phone.shown().length > 1);
    assert.deepEqual(
      phone.shown().map(({ title }) => title),
      ["@anna seen", "@Anna unseen"],
    );
  });

  it("forgets a browser that signed out, or that its push service no longer knows", async () => {
    const devices = async () => {
      const looker = await browserOf(anna);
      return looker.on(async (ctx) => (await ctx.get(MyDevices, {})).on.value.length);
    };
    const signedOut = service.browser("signed-out");
    const one = await browserOf(anna);
    await one.on(async (ctx) => (await ctx.get(MyDevices, {})).turnOn(signedOut.address, ctx));
    const before = await devices();
    await one.signOut();
    await say(t, session, yassin, "people", [tag(anna.person, "Anna"), " bye"]);
    while ((await devices()) !== before - 1) await delay(50);
    assert.deepEqual(signedOut.shown(), []);

    service.answer(410);
    await say(t, session, yassin, "people", [tag(anna.person, "Anna"), " gone"]);
    while ((await devices()) !== 0) await delay(50);
    service.answer(201);
  });

  it("tells whoever pressed the bell once that the agent is done, and whoever always wants to know", async () => {
    const [phone, browser] = [service.browser("bell"), await browserOf(anna)];
    const press = (on: boolean) => browser.on(async (ctx) => (await ctx.get(Bell, { session: coding })).press({ on }, ctx));
    const pressed = () => browser.on(async (ctx) => (await ctx.get(Bell, { session: coding })).pressed.value);
    const always = (on: boolean) =>
      browser.on(async (ctx) => (await ctx.get(MyPreferences, { key: Level.name })).set({ version: Level.version, value: on ? "all" : "needed" }, ctx));
    const heard = () => phone.shown().map(({ title, body }) => `${title} | ${body}`);
    await browser.on(async (ctx) => (await ctx.get(MyDevices, {})).turnOn(phone.address, ctx));
    const quiet = lines().length;

    await say(t, coding, anna, "agent", ["one"]);
    await delay(3000);
    assert.deepEqual(heard(), []);

    await press(true);
    await say(t, coding, yassin, "agent", ["two"]);
    await waitFor(() => heard().length === 1);
    assert.deepEqual(heard(), ["Done: Fix login | Answer 2 in code."]);
    assert.equal(await pressed(), null);
    assert.equal(phone.shown()[0]?.navigate, `http://127.0.0.1:${t.port}/at/w/${coding}?app=pi.coding.app`);

    await always(true);
    await say(t, coding, yassin, "agent", ["three"]);
    await delay(3000);
    assert.equal(heard().length, 1);
    await say(t, coding, anna, "agent", ["four"]);
    await waitFor(() => heard().length === 2);
    await press(false);
    await say(t, coding, anna, "agent", ["five"]);
    await delay(3000);
    assert.equal(heard().length, 2);
    await say(t, coding, anna, "agent", ["six"]);
    await waitFor(() => heard().length === 3);
    assert.deepEqual(heard().slice(1), ["Done: Fix login | Answer 4 in code.", "Done: Fix login | Answer 6 in code."]);
    assert.equal(lines().length, quiet);
    await always(false);
  });

  it("stays quiet about a muted project, but for a tag", async () => {
    const browser = await browserOf(yassin);
    const mute = (value: Record<string, number>) =>
      browser.on(async (ctx) => (await ctx.get(MyPreferences, { key: Muted.name })).set({ version: Muted.version, value }, ctx));
    const around = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
    await mute({ [around]: FOREVER });
    await browser.on(async (ctx) => (await ctx.get(MyPreferences, { key: Level.name })).set({ version: Level.version, value: "all" }, ctx));
    const before = lines().length;
    await say(t, coding, yassin, "agent", ["quiet"]);
    await delay(3000);
    assert.equal(lines().length, before);
    await say(t, session, anna, "people", [tag(yassin.person, "Yassin"), " still"]);
    while (lines().length === before) await delay(20);
    assert.equal(lines().at(-1), "@Yassin still | Anna tagged you.");
    await mute({ [around]: FOREVER, [coding]: 0 });
    await say(t, coding, yassin, "agent", ["loud"]);
    while (lines().length === before + 1) await delay(20);
    assert.match(lines().at(-1) as string, /^Done: Fix login/);
    await mute({});
    await browser.on(async (ctx) => (await ctx.get(MyPreferences, { key: Level.name })).set({ version: Level.version, value: "needed" }, ctx));
  });

  it("takes no address but a browser maker's", async () => {
    const { address } = service.browser("x");
    const annas = await browserOf(anna);
    for (const endpoint of ["http://127.0.0.1/x", "https://192.168.1.1/x", "https://jmt17.google.com.example.com/x", "https://evil.google.com/x"])
      await assert.rejects(annas.on(async (ctx) => (await ctx.get(MyDevices, {})).turnOn({ ...address, endpoint }, ctx)));
  });

  it("signs a page in that was opened at Pi's own address at Radius", async () => {
    const html = await (await fetch(`http://127.0.0.1:${t.port}/`, { headers: { accept: "text/html" } })).text();
    assert.ok(html.includes(JSON.stringify(SIGNED_OUT_SCRIPT)));
    assert.deepEqual(t.errors, []);
  });
});
