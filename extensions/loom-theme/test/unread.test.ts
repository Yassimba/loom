import assert from "node:assert/strict";
import { it } from "node:test";
import { leftUnread, marksAs } from "../unread.ts";

const read = { status: "idle", answeredAt: 500, left: 0 } as const;

it("a read chat can be marked as unread, and one so marked or not seen yet as read", () => {
  assert.equal(marksAs(read), "unread");
  assert.equal(marksAs({ ...read, left: 500 }), "read");
  assert.equal(marksAs({ ...read, status: "unread" }), "read");
});

it("offers neither for a chat with no answer, at work, or failed", () => {
  assert.equal(marksAs({ ...read, answeredAt: 0 }), undefined);
  assert.equal(marksAs({ ...read, status: "working", left: 500 }), undefined);
  assert.equal(marksAs({ ...read, status: "failed" }), undefined);
});

it("a newer answer ends the mark", () => {
  assert.equal(leftUnread({ ...read, left: 500 }), true);
  assert.equal(leftUnread({ ...read, answeredAt: 900, left: 500 }), false);
  assert.equal(leftUnread({ ...read, answeredAt: 0, left: 0 }), false);
});
