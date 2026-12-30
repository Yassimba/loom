import assert from "node:assert/strict";
import { it } from "node:test";
import { appOf, edgeOf, panelDoes, panelPressed, partOfPane, pinDoes, pinPressed, pinsOf, rowsOf, withPin } from "../apps.ts";

const noop = () => {};

it("reads a side entry's bundleApp field as input", () => {
  assert.equal(appOf({}), undefined);
  assert.equal(appOf({ bundleApp: true }), undefined);
  assert.equal(appOf({ bundleApp: { order: "1" } }), undefined);
  assert.equal(appOf({ bundleApp: { order: Number.NaN } }), undefined);
  assert.deepEqual(appOf({ bundleApp: { order: 10 } }), { order: 10, whole: undefined });
  // A full-screen form needs its app's id and both ways; else the entry is an app without one.
  assert.deepEqual(appOf({ bundleApp: { order: 10, whole: { app: "a.app", open: noop } } }), {
    order: 10,
    whole: undefined,
  });
  assert.deepEqual(appOf({ bundleApp: { order: 10, whole: { app: "a.app", open: noop, leave: noop } } }), {
    order: 10,
    whole: { app: "a.app", open: noop, leave: noop },
  });
});

it("lists the bundle's apps first, then the views the + menu offers, never the launcher itself", () => {
  const entries = [
    { slot: "side", part: "pi.files.pane", opens: "menu" },
    { slot: "header", part: "pi.x.header" },
    { slot: "side", part: "local.graph.pane", opens: "menu", bundleApp: { order: 20 } },
    { slot: "side", part: "pi.files.file", opens: "open" },
    { slot: "side", part: "yassimba.loom-theme.apps", opens: "menu" },
    { slot: "side", part: "local.tasks.pane", opens: "menu", bundleApp: { order: 10 } },
    { slot: "side", part: "pi.vcs.changes", opens: "menu" },
  ];
  const { apps, views } = rowsOf(entries, "yassimba.loom-theme.apps");
  assert.deepEqual(
    apps.map((row) => row.entry.part),
    ["local.tasks.pane", "local.graph.pane"],
  );
  assert.deepEqual(
    views.map((row) => row.entry.part),
    ["pi.files.pane", "pi.vcs.changes"],
  );
});

it("reads the kept pins as input", () => {
  assert.deepEqual(pinsOf(null), []);
  assert.deepEqual(pinsOf("{"), []);
  assert.deepEqual(pinsOf('{"a":1}'), []);
  assert.deepEqual(pinsOf('["a", 1, "", "b", "a"]'), ["a", "b"]);
  assert.equal(pinsOf(JSON.stringify(Array.from({ length: 40 }, (_, at) => `p${at}`))).length, 12);
});

it("pins a part last and unpins one pinned", () => {
  assert.deepEqual(withPin([], "a"), ["a"]);
  assert.deepEqual(withPin(["a"], "b"), ["a", "b"]);
  assert.deepEqual(withPin(["a", "b"], "a"), ["b"]);
  const full = Array.from({ length: 12 }, (_, at) => `p${at}`);
  assert.deepEqual(withPin(full, "new").at(-1), "new");
  assert.equal(withPin(full, "new").length, 12);
});

it("names the side entry a pane shows", () => {
  assert.equal(partOfPane("side:local.graph.pane"), "local.graph.pane");
  assert.equal(partOfPane("transcript"), undefined);
  assert.equal(partOfPane("thing:abc"), undefined);
  // A tab per piece (an open file) is no app's pane.
  assert.equal(partOfPane("side:pi.files.file/a.ts"), undefined);
  assert.equal(partOfPane("side:"), undefined);
});

it("says what the right-panel toggle does and reads", () => {
  const desktop = { phone: false, chat: true };
  assert.equal(panelDoes({ ...desktop, views: 0, beside: 0, hidden: false }), "launcher");
  assert.equal(panelDoes({ ...desktop, views: 2, beside: 2, hidden: false }), "hide");
  assert.equal(panelDoes({ ...desktop, views: 2, beside: 2, hidden: true }), "show");
  // Hidden views that were all closed meanwhile: nothing to show, the launcher.
  assert.equal(panelDoes({ ...desktop, views: 0, beside: 0, hidden: true }), "launcher");
  assert.equal(panelPressed({ ...desktop, views: 0, beside: 0, hidden: false }), false);
  assert.equal(panelPressed({ ...desktop, views: 2, beside: 2, hidden: false }), true);
  assert.equal(panelPressed({ ...desktop, views: 2, beside: 2, hidden: true }), false);
  // Every view a tab of the chat's group: nothing stands beside it, and a press puts them there.
  assert.equal(panelDoes({ ...desktop, views: 2, beside: 0, hidden: false }), "apart");
  assert.equal(panelPressed({ ...desktop, views: 2, beside: 0, hidden: false }), false);
  assert.equal(panelDoes({ ...desktop, views: 2, beside: 1, hidden: false }), "hide");
  assert.equal(panelPressed({ ...desktop, views: 2, beside: 1, hidden: false }), true);
  // A phone shows one view at a time: the chat, or a view in its place.
  const phone = { phone: true, hidden: false, beside: 0 };
  assert.equal(panelDoes({ ...phone, views: 0, chat: true }), "launcher");
  assert.equal(panelDoes({ ...phone, views: 1, chat: true }), "last");
  assert.equal(panelDoes({ ...phone, views: 1, chat: false }), "chat");
  assert.equal(panelPressed({ ...phone, views: 1, chat: true }), false);
  assert.equal(panelPressed({ ...phone, views: 1, chat: false }), true);
});

it("says what a pinned app's button does and reads", () => {
  const none = { area: false, shown: false, whole: false, inWhole: false };
  // Beside a session: its pane opened, or closed while it is the one shown.
  assert.equal(pinDoes({ ...none, area: true }), "open");
  assert.equal(pinDoes({ ...none, area: true, shown: true }), "close");
  assert.equal(pinPressed({ ...none, area: true, shown: true }), true);
  assert.equal(pinPressed({ ...none, area: true }), false);
  // No session: the full-screen form where it has one, and back from it, also with a session beside it there.
  assert.equal(pinDoes(none), "none");
  assert.equal(pinDoes({ ...none, whole: true }), "whole");
  assert.equal(pinDoes({ ...none, whole: true, inWhole: true }), "leave");
  assert.equal(pinDoes({ area: true, shown: true, whole: true, inWhole: true }), "leave");
  assert.equal(pinPressed({ ...none, whole: true, inWhole: true }), true);
  // An app without a full-screen form is never "in" one.
  assert.equal(pinDoes({ ...none, inWhole: true }), "none");
});

it("writes where the content area starts as a length, whole and never left of the window", () => {
  assert.equal(edgeOf(304.4), "304px");
  assert.equal(edgeOf(52.5), "53px");
  assert.equal(edgeOf(0), "0px");
  assert.equal(edgeOf(-12), "0px");
  assert.equal(edgeOf(Number.NaN), "0px");
});
