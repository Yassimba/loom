import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { it } from "node:test";
import { readChangelog } from "../src/changelog.ts";
import { NEWS, type News } from "../src/features.ts";
import { newsFor, nextStep, unseen, withDone, withSeen } from "../src/progress.ts";
import { madeAfter } from "../src/session-time.ts";

const all = () => true;

it("shows no news to someone new, and only what is new to others", () => {
  assert.deepEqual(unseen(NEWS, null), []);
  assert.deepEqual(unseen(NEWS, ["from-an-older-version"]), NEWS);
  assert.deepEqual(unseen(NEWS, withSeen({ done: [], seen: null }).seen), []);
});

it("leaves out news about a plugin that is off, or that only an owner can use", () => {
  const forAll: News = { id: "a", plugin: "cite", title: "", what: "", picture: "reply", how: "" };
  const forOwner: News = { ...forAll, id: "b", plugin: "genui", owner: true };
  const news = [forAll, forOwner];
  assert.deepEqual(newsFor(all, true, news), news);
  assert.deepEqual(newsFor(all, false, news), [forAll]);
  assert.deepEqual(
    newsFor((plugin) => plugin !== "cite", true, news),
    [forOwner],
  );
});

it("goes to the first step that is not done and whose plugin is on", () => {
  assert.equal(nextStep(all, [])?.id, "card");
  assert.equal(nextStep((name) => name !== "genui", [])?.id, "cite");
  const { done } = withDone(withDone({ done: ["card"], seen: null }, "cite"), "cite");
  assert.deepEqual(done, ["card", "cite"]);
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

- 0a1b2c3: Cite: selects faster

## 1.9.0

### Patch Changes

- 0a1b2c3: In OpenCode, skills load.

## 1.8.0

### Minor Changes

- 0a1b2c3: Themes
`;
  assert.deepEqual(readChangelog(text, 2), [
    { version: "2.0.0", bigger: ["The new plugin **Beads**\nshows issues."], smaller: ["Cite: selects faster"] },
    { version: "1.8.0", bigger: ["Themes"], smaller: [] },
  ]);
});

it("can read Loom's own changelog", () => {
  const releases = readChangelog(readFileSync(resolve(import.meta.dirname, "../../../CHANGELOG.md"), "utf8"), 5);
  assert.equal(releases.length, 5);
  assert.ok(releases.every(({ version }) => /^\d+\.\d+\.\d+$/.test(version)));
});

it("knows a chat that was made before the person asked for help", () => {
  const session = "01a2cbaf-88b9-710e-82e2-8dffd2dd0241";
  const made = 0x01a2cbaf88b9;
  assert.ok(madeAfter(session, made - 1000));
  assert.ok(!madeAfter(session, made + 3_600_000));
});
