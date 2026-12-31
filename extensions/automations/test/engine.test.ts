import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { draftOf, emptyDraft, nameOf, whenOf } from "../src/draft.ts";
import { type Engine, type Fire, type Outcome, openEngine, type Work } from "../src/engine.ts";
import { curlOf, pretty } from "../src/payload.ts";
import { checkCron, cronOf, momentOf, newsIn, planOf } from "../src/when.ts";
import { otherText } from "../words.ts";

const NOW = Date.parse("2027-01-05T08:00:00Z");

it("says a custom schedule in words, but not where they would be wrong", () => {
  assert.match(otherText("0 9 1 * *"), /^At 0?9:00( AM)?, on day 1 of the month$/);
  assert.match(otherText("*/15 9-17 * * *"), /^Every 15 minutes, between /);
  assert.match(otherText("0 9 * * 1#2"), /on the second Monday of the month$/);
  for (const cron of ["*/7 * * * *", "0 */5 * * *", "0 9 */2 * *", "nonsense"]) assert.equal(otherText(cron), cron);
});

describe("payload", () => {
  it("writes a command that a shell reads back as the same data", () => {
    const data = pretty(`{"say":"it's $HOME \\"now\\""}`);
    const said = execFileSync("sh", ["-c", curlOf("https://a.b/hook", data).replace("curl", "printf '%s\\n'")], { encoding: "utf8" });
    assert.ok(said.endsWith(`--data-raw\n${data}\n`), said);
  });
  it("leaves what it can't write better as it is", () => {
    const large = JSON.stringify(Array(40_000).fill(1));
    for (const data of ["a=1&b=2", '{"id":12345678901234567890}', large]) assert.equal(pretty(data), data);
  });
});

describe("when", () => {
  it("turns a moment into the cron line that next matches it", () => {
    assert.deepEqual(cronOf({ kind: "once", at: Date.parse("2027-03-09T14:05:30Z") }), { cron: "30 5 14 9 3 *", timezone: "UTC" });
  });
  it("refuses a time without a zone, in the past, or a year away", () => {
    assert.equal(momentOf("2027-01-05T10:00:00+01:00", NOW), Date.parse("2027-01-05T09:00:00Z"));
    assert.throws(() => momentOf("2027-01-06T09:00:00", NOW), /no time zone/);
    assert.throws(() => momentOf("2027-01-05T07:00:00Z", NOW), /has passed/);
    assert.throws(() => momentOf("2028-01-06T07:00:00Z", NOW), /at most a year/);
  });
  it("refuses cron with seconds", () => {
    checkCron("0 9 * * 1-5");
    assert.throws(() => checkCron("* * * * * *"), /five fields/);
  });
  it("reads the common cron lines as people say them, and leaves the others", () => {
    assert.deepEqual(planOf("*/15 * * * *"), { kind: "minutes", every: 15 });
    assert.deepEqual(planOf("0 * * * *"), { kind: "hourly", every: 1, minute: 0 });
    assert.deepEqual(planOf("5 */6 * * *"), { kind: "hourly", every: 6, minute: 5 });
    assert.deepEqual(planOf("30 9 * * 1-5"), { kind: "days", days: [1, 2, 3, 4, 5], hour: 9, minute: 30 });
    assert.deepEqual(planOf("0 8 * * MON,sat,7"), { kind: "days", days: [0, 1, 6], hour: 8, minute: 0 });
    for (const cron of ["*/7 * * * *", "0 */5 * * *", "0 9 1 * *", "0 9,17 * * *", "0 9 * * 5-1", "0 9 * * 1#2"])
      assert.deepEqual(planOf(cron), { kind: "other" }, cron);
  });
  it("sees no news in nothing, or in the same as last time", () => {
    assert.equal(newsIn(" \n", ""), undefined);
    assert.equal(newsIn("a\n", "a"), undefined);
    assert.equal(newsIn("b\n", "a"), "b");
    assert.equal(newsIn("c\nb\na\n", "a\nb"), "c");
    assert.equal(newsIn("a\n", "a\nb"), undefined);
  });
});

describe("the form", () => {
  const now = new Date(2027, 0, 5, 8, 0);
  const plan = (cron: string) => draftOf({ name: "a", task: "b", check: "", when: { kind: "cron", cron, timezone: "UTC" } }, now, "Europe/Amsterdam");
  it("shows a plan as its fields, and makes the same plan of them", () => {
    const shown = { "0 * * * *": "hour", "30 8 * * *": "day", "5 9 * * 1-5": "weekdays", "0 16 * * 5": "week", "0 9 * * 1,3": "custom", "0 9 1 * *": "custom" };
    for (const [cron, repeat] of Object.entries(shown)) {
      const draft = plan(cron);
      assert.equal(draft.repeat, repeat, cron);
      assert.deepEqual(whenOf(draft), { kind: "cron", cron, timezone: "UTC" });
    }
    assert.deepEqual(whenOf({ ...emptyDraft(now, "UTC"), repeat: "webhook" }), { kind: "webhook" });
    const at = new Date(2027, 0, 6, 17, 30).getTime();
    assert.deepEqual(whenOf(draftOf({ name: "a", task: "b", check: "", when: { kind: "once", at } }, now, "UTC")), { kind: "once", at });
  });
  it("has no plan while its field is empty", () => {
    for (const fields of [{ time: "" }, { repeat: "once", moment: "" }, { repeat: "custom", cron: " " }] as const)
      assert.equal(whenOf({ ...emptyDraft(now, "UTC"), ...fields }), undefined);
  });
  it("names it after the start of its task", () => {
    assert.equal(nameOf("Give me the news.\nIn Dutch"), "Give me the news");
    assert.equal(nameOf("Look for news about solid-state batteries from the last day"), "Look for news about solid-state…");
  });
});

describe("the engine", () => {
  let dir: string;
  let engine: Engine;
  let steps: string[];
  let ends: Outcome[];
  let work: Work;
  const fire: Fire = { automation: "a", from: "hand", event: "" };

  const open = async () => {
    engine = openEngine(
      join(dir, "engine.sqlite"),
      {
        begin: (...args) => work.begin(...args),
        check: (...args) => work.check(...args),
        agent: (...args) => work.agent(...args),
        end: (...args) => work.end(...args),
      },
      () => {},
    );
    await engine.start();
  };
  const ended = async (count = 1) => {
    for (let tries = 0; tries < 400 && ends.length < count; tries++) await delay(25);
    assert.equal(ends.length, count);
  };
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "automations-"));
    steps = [];
    ends = [];
    work = {
      begin: async () => steps.push("begin") > 0,
      check: async () => {
        steps.push("check");
        return { news: "news", seen: "old\nnews" };
      },
      agent: async (_fire, _run, news) => {
        steps.push(`agent:${news}`);
        return { answered: true, text: "report" };
      },
      end: async (_fire, _run, outcome) => void ends.push(outcome),
    };
    await open();
  });
  afterEach(async () => {
    await engine.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  it("checks, then has the agent work on what is new", async () => {
    await engine.fire(fire);
    await ended();
    assert.deepEqual(steps, ["begin", "check", "agent:news"]);
    assert.deepEqual(ends, [{ state: "done", text: "report", seen: "old\nnews" }]);
  });

  it("wakes no agent without news", async () => {
    work.check = async () => ({ news: null, seen: "" });
    await engine.fire(fire);
    await ended();
    assert.deepEqual([steps, ends], [["begin"], [{ state: "quiet", text: "" }]]);
  });

  it("tries a failing check again, then says why it failed", async () => {
    let tries = 0;
    work.check = async () => {
      tries++;
      throw new Error("no network");
    };
    await engine.fire(fire);
    await ended();
    assert.equal(tries, 3);
    assert.deepEqual(ends, [{ state: "failed", text: "no network" }]);
  });

  it("goes on after a restart without repeating finished steps", async () => {
    const working = Promise.withResolvers<void>();
    const stopped = Promise.withResolvers<never>();
    work.agent = () => {
      working.resolve();
      return stopped.promise;
    };
    await engine.fire(fire);
    await working.promise;
    stopped.reject(new Error("the server stops"));
    await engine.stop();
    work.agent = async () => {
      steps.push("agent again");
      return { answered: true, text: "report" };
    };
    await open();
    await ended();
    assert.deepEqual(steps, ["begin", "check", "agent again"]);
  });

  it("takes a delivery sent twice once", async () => {
    await engine.fire({ ...fire, from: "webhook" }, "delivery-1");
    await engine.fire({ ...fire, from: "webhook" }, "delivery-1");
    await engine.fire({ ...fire, from: "webhook" }, "delivery-2");
    await ended(2);
    await delay(1200);
    assert.equal(ends.length, 2);
  });

  it("forgets runs that ended more than 30 days ago", async () => {
    await engine.fire(fire);
    await engine.fire(fire);
    await ended(2);
    await engine.stop();
    const db = new DatabaseSync(join(dir, "engine.sqlite"));
    const count = () => db.prepare("SELECT (SELECT count(*) FROM workflow_runs) runs, (SELECT count(*) FROM step_attempts) steps").get();
    db.exec("UPDATE workflow_runs SET finished_at = '2020-01-01T00:00:00.000Z' WHERE id = (SELECT id FROM workflow_runs LIMIT 1)");
    await open();
    assert.deepEqual({ ...count() }, { runs: 1, steps: 4 });
    db.close();
  });

  it("runs at its moment, and not once it is taken off the plan", async () => {
    const at = Math.ceil(Date.now() / 1000) * 1000 + 1000;
    assert.equal(await engine.plan("a", { kind: "once", at }), at);
    await engine.plan("b", { kind: "once", at });
    await engine.unplan("b");
    await ended();
    assert.ok(Date.now() >= at);
    await assert.rejects(engine.plan("c", { kind: "cron", cron: "0 99 * * *", timezone: "UTC" }));
    await assert.rejects(engine.plan("c", { kind: "cron", cron: "0 9 * * *", timezone: "Mars/Base" }));
  });
});
