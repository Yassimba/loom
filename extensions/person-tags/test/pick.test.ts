import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { SharedSessionMention } from "../../shared-pis/contract.ts";
import type { Tag } from "../inbox.ts";
import { SHARED_SESSION, type TaggedSession, taggedItems, withTag } from "../mention.ts";

const tagged = (session: string, name: string, by: string, raisedAt: number) =>
  ({ request: session, type: "", raisedAt, session, message: { conversation: "1", entry: 1, text: "hi" }, from: { name, by } }) as unknown as Tag;
const tags = [tagged("a", "Launch", "Anna", 1), tagged("b", "Viewer", "Bjorn", 3), tagged("a", "Launch", "Bjorn", 2)];
const labels = (query: string, own?: string) => taggedItems(tags, query, own as SessionId).map(({ label, hint }) => `${label}: ${hint}`);

it("lists each tagged session once, the newest tag first, without the one you are in", () => {
  assert.deepEqual(labels(""), ["Viewer: Bjorn tagged you", "Launch: Bjorn tagged you"]);
  assert.deepEqual(labels("lau"), ["Launch: Bjorn tagged you"]);
  assert.deepEqual(labels("", "b"), ["Launch: Bjorn tagged you"]);
  assert.deepEqual(labels("zzz"), []);
});

it("keeps a person above the sessions they tagged you in when you type their name", () => {
  const [item] = taggedItems(tags, "bjorn");
  assert.ok(item && item.score < 1);
  assert.ok((taggedItems(tags, "viewer")[0]?.score ?? 0) > 101);
});

it("reads a session on another Pi as Shared sessions does", () => assert.equal(SHARED_SESSION, SharedSessionMention.name));

it("gives an agent the message, also when it may not open the session", () => {
  const subject = { session: "a", conversation: "1", entry: 7, by: "Anna", text: "check the date" } as unknown as TaggedSession;
  const words = (there: Parameters<typeof withTag>[1]) => JSON.stringify(withTag(subject, there));
  const open = words({ kind: "expanded", attributes: [], content: [{ type: "text", text: "Session Launch." }] });
  assert.match(open, /Session Launch\..*Anna asked for attention there, in entry 7 of conversation 1:.*check the date/);
  assert.match(words({ kind: "unavailable", reason: "no role" }), /check the date.*The session itself was not read: no role\./);
});
