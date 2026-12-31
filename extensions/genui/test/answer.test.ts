import assert from "node:assert/strict";
import { it } from "node:test";
import { answerText } from "../answer.ts";

it("tells each field, and whatever else the person changed", () => {
  const card = "root = Col([Slider($seats, 1, 50)])\n$seats = 10\n$picked = []\n$hidden = 1";
  const start = { $seats: 10, $picked: [], $hidden: 1 };
  assert.equal(answerText("Go", card, start, start), "Go\n\nseats: 10");
  assert.equal(
    answerText("Go", card, { ...start, $picked: ["Beads", { id: 1, name: "RTK", done: true }] }, start),
    "Go\n\nseats: 10\npicked:\n- Beads\n- name: RTK, done: true",
  );
  assert.equal(answerText("Go", "", { form: { mail: { value: "a@b.nl", componentType: "Input" } } }, {}), "Go\n\nmail: a@b.nl");
});
