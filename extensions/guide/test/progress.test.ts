import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { it } from "node:test";
import { readChangelog } from "../src/changelog.ts";
import { NEWS, type News } from "../src/features.ts";
import { HISTORY, withHistory } from "../src/history.ts";
import { newsFor, nextStep, unseen, withDone, withSeen } from "../src/progress.ts";
import { madeAfter } from "../src/session-time.ts";

const all = () => true;

it("shows no news to someone new, and only what is new to others", () => {
  assert.deepEqual(unseen(NEWS, null), []);
  assert.deepEqual(unseen(NEWS, ["from-an-older-version"]), NEWS);
  assert.deepEqual(unseen(NEWS, withSeen({ done: [], seen: null }).seen), []);
});

it("leaves out news about a plugin that is off, or that only an owner can use", () => {
  const forAll: News = { id: "a", plugin: "projections", title: "", what: "", picture: "reply" };
  const forOwner: News = { ...forAll, id: "b", plugin: "genui", owner: true };
  const news = [forAll, forOwner];
  assert.deepEqual(newsFor(all, true, news), news);
  assert.deepEqual(newsFor(all, false, news), [forAll]);
  assert.deepEqual(
    newsFor((plugin) => plugin !== "projections", true, news),
    [forOwner],
  );
});

it("goes to the first step that is not done and whose plugin is on", () => {
  assert.equal(nextStep(all, [])?.id, "card");
  assert.equal(nextStep((name) => name !== "genui", [])?.id, "annotate");
  const { done } = withDone(withDone({ done: ["card"], seen: null }, "annotate"), "annotate");
  assert.deepEqual(done, ["card", "annotate"]);
  assert.equal(nextStep(all, [...done, "skill"]), undefined);
});

it("reads what changed, without commits and without other apps", () => {
  const text = `# loom

## 2.0.0

### Major Changes

- 0a1b2c3: In Pi Roam, the new plugin **Beads**
  shows issues.
- 0a1b2c3: In the terminal client, type \`/beads\`.

### Patch Changes

- 0a1b2c3: Beads: opens faster

## 1.9.0

### Patch Changes

- 0a1b2c3: In OpenCode, skills load.

## 1.8.0

### Minor Changes

- 0a1b2c3: Themes
`;
  assert.deepEqual(readChangelog(text), [
    { version: "2.0.0", changes: ["The new plugin **Beads**\nshows issues.", "Beads: opens faster"] },
    { version: "1.8.0", changes: ["Themes"] },
  ]);
});

it("shows every version since Loom works in Pi, each once", () => {
  const text = readFileSync(resolve(import.meta.dirname, "../../../CHANGELOG.md"), "utf8");
  const released = [...text.matchAll(/^## (\d+\.\d+\.\d+)$/gm)].map(([, version]) => version);
  const sinceStart = released.slice(0, released.indexOf("3.0.0") + 1);
  const shown = withHistory(readChangelog(text)).map(({ version }) => version);
  assert.deepEqual(
    shown.filter((it) => HISTORY.some(({ version }) => version === it)),
    sinceStart.slice(-HISTORY.length),
  );
  assert.equal(new Set(shown).size, shown.length);
});

it("puts a version after the history on top of it", () => {
  const next = { version: "99.0.0", changes: ["New."] };
  assert.deepEqual(withHistory([next, { version: "3.21.2", changes: ["Long."] }, { version: "2.0.0", changes: ["Old."] }]), [next, ...HISTORY]);
});

it("knows a chat that was made before the person asked for help", () => {
  const session = "01a2cbaf-88b9-710e-82e2-8dffd2dd0241";
  const made = 0x01a2cbaf88b9;
  assert.ok(madeAfter(session, made - 1000));
  assert.ok(!madeAfter(session, made + 3_600_000));
});
