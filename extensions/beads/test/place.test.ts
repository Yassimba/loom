import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Bead } from "../contract.ts";
import { closest, type LiveChat, looseChats, mostUrgent, needsYou, sectionOf } from "../src/place.ts";

const NOW = Date.parse("2026-12-31T12:00:00Z");
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString();
const bead = (group: Bead["group"], more: Partial<Bead> = {}): Bead => ({
  ...{ id: "a", project: "/app", title: "a", type: "task", priority: 2, status: "open", assignee: "", sessions: ["chat"], labels: [], blockedBy: [] },
  ...{ group, updatedAt: ago(1) },
  ...more,
});
const live = (status: LiveChat["status"], session = "chat", parent = "app") => new Map([[session, { session, status, name: session, parent }]]);
const NONE = new Map<string, LiveChat>();

describe("where a bead stands", () => {
  const old = { updatedAt: ago(25) };
  it("keeps a closed bead closed, whatever its chat does", () => assert.equal(sectionOf(bead("done"), live("failed"), NOW), "done"));
  it("asks the person when the bead or its chat does", () => {
    assert.equal(sectionOf(bead("you"), NONE, NOW), "you");
    for (const group of ["working", "ready", "blocked"] as const) {
      assert.equal(sectionOf(bead(group), live("needs-you"), NOW), "you");
      assert.equal(sectionOf(bead(group), live("failed"), NOW), "you");
    }
    assert.equal(sectionOf(bead("working"), live("failed", "another"), NOW), "working");
  });
  it("keeps the group that br gives to a bead that nobody started", () => {
    for (const group of ["ready", "blocked", "later"] as const) assert.equal(sectionOf(bead(group, old), NONE, NOW), group);
  });
  it("calls a bead stalled after a day without an update or a chat at work", () => {
    assert.equal(sectionOf(bead("working", { updatedAt: ago(23) }), NONE, NOW), "working");
    assert.equal(sectionOf(bead("working", old), live("working"), NOW), "working");
    assert.equal(sectionOf(bead("working", old), NONE, NOW), "stalled");
    assert.equal(sectionOf(bead("working", old), live("new-answer"), NOW), "stalled");
  });
});

describe("chats without a bead", () => {
  const projects = [
    { folder: "/app", name: "App", workspaces: ["app"], hasBeads: true, problem: "" },
    { folder: "/bare", name: "Bare", workspaces: ["bare"], hasBeads: false, problem: "" },
  ] as unknown as Parameters<typeof looseChats>[2];
  const sessions = (chats: ReadonlyMap<string, LiveChat>, beads: Bead[]) => looseChats(chats, beads, projects).map(({ session }) => session);
  it("shows only chats in projects that have beads", () => {
    assert.deepEqual(sessions(live("working"), []), ["chat"]);
    assert.deepEqual(sessions(live("working", "chat", "bare"), []), []);
    assert.deepEqual(sessions(live("working", "chat", "elsewhere"), []), []);
  });
  it("leaves out a chat on a bead, and one that only finished its bead", () => {
    assert.deepEqual(sessions(live("working"), [bead("working")]), []);
    for (const status of ["new-answer", "failed"] as const) assert.deepEqual(sessions(live(status), [bead("done")]), []);
    assert.deepEqual(sessions(live("working"), [bead("done")]), ["chat"]);
  });
  it("counts beads and loose chats that need the person", () => {
    const chats = new Map([...live("failed"), ...live("needs-you", "loose"), ...live("working", "busy")]);
    assert.equal(needsYou([bead("working"), bead("ready", { sessions: [] })], chats, projects, NOW), 2);
  });
});

it("names the chat on a bead that needs the person before one that works", () => {
  const chats = [...live("working", "a").values(), ...live("needs-you", "b").values(), ...live("failed", "c").values()];
  assert.equal(mostUrgent(chats)?.session, "b");
  assert.equal(mostUrgent([]), undefined);
});

it("puts the beads with the closest titles first", () => {
  const titled = (title: string) => bead("ready", { id: title, title });
  const all = [titled("Buy paint"), titled("Draw the map"), titled("Store the map tiles")];
  assert.deepEqual(
    closest("How do I store map tiles?", all).map(({ title }) => title),
    ["Store the map tiles", "Draw the map", "Buy paint"],
  );
});
