import assert from "node:assert/strict";
import { it } from "node:test";
import { JSDOM } from "jsdom";
import { passageIn, rangeOf } from "../passage.ts";
import { placeButton, placePanel } from "../place.ts";

const { window } = new JSDOM(`<section data-transcript="1">
	<div data-row-key="a" data-scroll-anchor="entry:8"><p>Why is it 🙂 stale?</p><time>09:16</time></div>
	<div data-row-key="b" data-scroll-anchor="entry:12"><div data-transcript-answer="">
		<p>The <b>old</b> row,
the old row.</p><ul>
			<li>One</li><li>Two</li></ul>
		<table><tbody><tr><td>x</td><td>y</td></tr></tbody></table><pre>a
  b</pre></div><time>09:17</time></div>
	<div data-row-key="c" data-scroll-anchor="run:3"><button style="user-select: none">Copy</button><p>ls</p></div>
</section>`);
Object.assign(globalThis, {
  document: window.document,
  getComputedStyle: window.getComputedStyle.bind(window),
  NodeFilter: window.NodeFilter,
  Text: window.Text,
  Element: window.Element,
  HTMLBRElement: window.HTMLBRElement,
});
const transcript = window.document.querySelector("section")!;

function range(from: string, to: string, last = false): Range {
  const walker = window.document.createTreeWalker(transcript, window.NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  const first = nodes.find((node) => node.data.includes(from))!;
  const end = (last ? nodes.findLast((node) => node.data.includes(to)) : nodes.find((node) => node.data.includes(to)))!;
  const made = window.document.createRange();
  made.setStart(first, first.data.indexOf(from));
  made.setEnd(end, end.data.lastIndexOf(to) + to.length);
  return made;
}

it("tells which of two equal words was selected, and finds it again", () => {
  const passage = passageIn(transcript, range("the old", "the old"))!;
  assert.deepEqual(
    { ...passage, after: passage.after.slice(0, 9) },
    { from: "answer", entry: 12, start: 13, end: 20, before: "The old row, ", text: "the old", after: " row.\nOne" },
  );
  assert.equal(rangeOf(transcript, passage)?.toString(), "the old");
  assert.equal(rangeOf(transcript, { ...passage, text: "the new" }), undefined);
});

it("keeps blocks, cells and code apart, and leaves out times and buttons", () => {
  assert.equal(passageIn(transcript, range("One", "  b"))?.text, "One\nTwo\nx\ty\na\n  b");
  const across = passageIn(transcript, range("stale", "ls"))!;
  assert.equal(across.text, "stale?\n\nThe old row, the old row.\nOne\nTwo\nx\ty\na\n  b\n\nls");
  assert.deepEqual([across.from, across.entry, across.through], ["message", 8, undefined]);
  assert.equal(passageIn(transcript, range("09:16", "09:16")), undefined);
  assert.equal(passageIn(transcript, range("ls", "ls"))?.from, "other");
});

it("keeps the button and the panel in view", () => {
  const view = { left: 0, top: 0, width: 390, height: 844 };
  const button = { width: 80, height: 34 };
  const at = (top: number) => ({ left: 0, top, width: 60, height: 20 });
  assert.deepEqual(placeButton(at(300), button, view, false), { left: 8, top: 258 });
  assert.equal(placeButton(at(4), button, view, false).top, 32);
  assert.equal(placeButton(at(300), button, view, true).top, 348);
  assert.ok(placeButton(at(820), button, view, true).top < 820);
  const keyboard = { ...view, top: 40, height: 400 };
  assert.deepEqual(placePanel(at(600), { width: 374, height: 160 }, keyboard, true), { left: 8, top: 272 });
});
