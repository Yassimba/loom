import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Choices, FOREVER, mutedUntil, type News, rings, tomorrowMorning, withMute } from "../notifications/choices.ts";

const NOW = 1_000_000;
const [chat, project, pi] = ["chat", "project", "pi"] as WorkspaceId[] as [WorkspaceId, WorkspaceId, WorkspaceId];
const path = [chat, project, pi];
const standard: Choices = { level: "needed", pausedUntil: 0, muted: {} };
const ring = (kind: News["kind"], choices: Partial<Choices> = {}, bell = false) => rings({ ...standard, ...choices }, { kind, path, bell }, NOW);

describe("what rings", () => {
  it("is only what needs you, at first", () => {
    assert.equal(ring("needed"), true);
    assert.equal(ring("tag"), true);
    assert.equal(ring("done"), false);
  });

  it("is an agent that is done too, for everything or with the bell", () => {
    assert.equal(ring("done", { level: "all" }), true);
    assert.equal(ring("done", {}, true), true);
  });

  it("is nothing at all when set so, but for the bell", () => {
    for (const kind of ["needed", "tag", "done"] as const) assert.equal(ring(kind, { level: "none" }), false);
    assert.equal(ring("done", { level: "none" }, true), true);
  });

  it("is only a tag or the bell in a muted chat or project", () => {
    for (const place of path) {
      const muted = { [place]: FOREVER };
      assert.equal(ring("needed", { muted }), false);
      assert.equal(ring("done", { muted, level: "all" }), false);
      assert.equal(ring("tag", { muted }), true);
      assert.equal(ring("done", { muted }, true), true);
    }
  });

  it("is nothing while paused, and everything after", () => {
    for (const kind of ["needed", "tag", "done"] as const) assert.equal(ring(kind, { level: "all", pausedUntil: NOW + 1 }, true), false);
    assert.equal(ring("needed", { pausedUntil: NOW }), true);
  });
});

describe("muting", () => {
  it("ends at its time, and the closest choice wins", () => {
    assert.equal(mutedUntil({ [chat]: NOW }, path, NOW), 0);
    assert.equal(mutedUntil({ [project]: FOREVER }, path, NOW), FOREVER);
    assert.equal(mutedUntil({ [project]: FOREVER, [chat]: 0 }, path, NOW), 0);
    assert.equal(mutedUntil({ [project]: FOREVER, [chat]: NOW - 1 }, path, NOW), FOREVER);
  });

  it("keeps no more than it needs", () => {
    const muted = withMute({ [project]: FOREVER, old: NOW - 1 }, path, 0, NOW);
    assert.deepEqual(muted, { [project]: FOREVER, [chat]: 0 });
    assert.deepEqual(withMute({ [chat]: FOREVER }, path, 0, NOW), {});
    assert.deepEqual(withMute(muted, [project, pi], 0, NOW), {});
    assert.deepEqual(withMute({}, path, NOW + 5, NOW), { [chat]: NOW + 5 });
  });

  it("until tomorrow ends at eight the next morning", () => {
    const end = new Date(tomorrowMorning(new Date(2026, 11, 31, 23, 30).getTime()));
    assert.deepEqual([end.getFullYear(), end.getMonth(), end.getDate(), end.getHours(), end.getMinutes()], [2027, 0, 1, 8, 0]);
  });
});
