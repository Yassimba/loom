import assert from "node:assert/strict";
import { it } from "node:test";
import { JSDOM } from "jsdom";
import { ownsSteps, passageIn, rangeOf } from "../passage.ts";
import { besideChat, placeButton, placeInCorner, placePanel } from "../place.ts";
import { elementOf, lastAnswer, passageOf, thingAround } from "../things.ts";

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
  CSS: { escape: (text: string) => text.replace(/[^\w-]/g, "\\$&") },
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
  const chat = { left: 300, top: 0, width: 900, height: 844 };
  const words = { left: 404, top: 300, width: 100, height: 20 };
  assert.deepEqual(placePanel(words, { width: 352, height: 130 }, chat, false), { left: 386, top: 328 }, "its words start where the annotated words start");
});

it("names a whole answer, a diagram and a picture under Steps, and finds them again", () => {
  const page = window.document.createElement("section");
  page.innerHTML = `
    <div data-row-key="a" data-scroll-anchor="entry:4"><article data-transcript-answer="final"><p>Two ways out.</p>
      <figure role="img" data-state="drawn"><svg><text>Cache</text></svg></figure><figure role="img" data-state="drawn"><svg><text>Row</text></svg></figure>
      <time>09:17</time></article></div>
    <div data-transcript-steps="1"><div data-step="call-7"><button>Read shot.png</button><div data-transcript-images=""><div><img data-transcript-image="failed"></div><button><img data-transcript-image="loaded"></button></div></div></div>`;
  const [cache, row] = page.querySelectorAll("figure");
  const answer = page.querySelector("article")!;
  const image = page.querySelector('[data-transcript-image="loaded"]')!;
  const { thing, nth, entry, text } = passageOf(row!)!;
  assert.deepEqual({ thing, nth, entry, text }, { thing: "diagram", nth: 2, entry: 4, text: "Row" });
  assert.equal(elementOf(page, passageOf(row!)!), row);
  assert.equal(thingAround(cache!.querySelector("text")!), cache);
  assert.equal(thingAround(answer.querySelector("p")!), undefined);
  assert.equal(thingAround(image.parentElement!), image);
  assert.match(passageOf(answer)!.text, /^Two ways out\./);
  assert.equal(elementOf(page, passageOf(answer)!), answer);
  assert.equal(lastAnswer(page), answer);
  assert.deepEqual(passageOf(image), {
    from: "other",
    thing: "picture",
    nth: 2,
    call: "call-7",
    start: 0,
    end: 13,
    before: "",
    text: "Read shot.png",
    after: "",
  });
});

it("keeps the button of a tall card in view", () => {
  const scroller = { left: 0, top: 50, width: 800, height: 600 };
  const size = { width: 60, height: 30 };
  assert.deepEqual(placeInCorner({ left: 100, top: 200, width: 400, height: 100 }, size, scroller), { left: 432, top: 185 });
  assert.equal(placeInCorner({ left: 100, top: -900, width: 400, height: 2_000 }, size, scroller).top, 58);
});

it("keeps the panel off the sidebar, unless the chat is too narrow", () => {
  const view = { left: 0, top: 0, width: 1_200, height: 800 };
  const size = { width: 352, height: 150 };
  assert.deepEqual(besideChat(view, { left: 300, top: 40, width: 900, height: 700 }, size), { ...view, left: 300, width: 900 });
  assert.equal(besideChat(view, { left: 900, top: 40, width: 300, height: 700 }, size), view);
});

it("gives the steps to the chat that they belong to, with two chats open", () => {
  const other = window.document.createElement("section");
  other.setAttribute("data-transcript", "2");
  window.document.body.append(other);
  const steps = window.document.createElement("div");
  steps.innerHTML = '<div data-step="3"></div>';
  assert.equal(ownsSteps(transcript, steps), true);
  assert.equal(ownsSteps(other, steps), false);
  other.remove();
});

it("names one box, one arrow and one bar, and finds a box again", () => {
  const page = window.document.createElement("section");
  page.innerHTML = `
    <div data-row-key="a" data-scroll-anchor="entry:4"><article data-transcript-answer="final"><figure role="img" data-state="drawn"><svg>
      <g class="pele-edge" data-id="L_A_B_0"><path></path></g><g class="pele-edge" data-id="edge0"><path></path></g>
      <g class="pele-edge-label" data-id="L_A_B_0"><text>then</text></g>
      <g class="pele-node" data-id="A"><rect></rect><text>Write</text></g><g class="pele-node" data-id="B"><text>Fill</text></g>
      <path class="pele-slice" data-id="Dogs"></path></svg></figure></article></div>
    <div data-row-key="b" data-scroll-anchor="entry:5"><div data-genui-card=""><h3>Trips</h3><div data-genui-chart="Chart" data-genui-part="Chart"><svg><path data-genui-part="Tue, trips: 8"></path><rect></rect></svg></div></div></div>`;
  const annotated = (selector: string) => {
    const { thing, path, entry } = passageOf(thingAround(page.querySelector(selector)!)!)!;
    return { thing, path, entry };
  };
  assert.deepEqual(annotated("rect"), { thing: "diagram", path: [{ id: "A", name: "Write" }], entry: 4 });
  assert.deepEqual(annotated(".pele-edge path"), { thing: "diagram", path: [{ id: "L_A_B_0", name: "Write → Fill (then)" }], entry: 4 });
  assert.deepEqual(annotated('[data-id="edge0"] path'), { thing: "diagram", path: [{ id: "edge0", name: "Arrow 2" }], entry: 4 });
  assert.deepEqual(annotated(".pele-slice").path, [{ id: "Dogs", name: "Dogs" }]);
  assert.deepEqual(annotated("[data-genui-chart] path"), { thing: "card", path: [{ name: "Chart" }, { name: "Tue, trips: 8" }], entry: 5 });
  assert.deepEqual(annotated("[data-genui-chart] rect"), { thing: "card", path: [{ name: "Chart" }], entry: 5 });
  assert.equal(annotated("h3").thing, "card");
  const box = page.querySelector('[data-id="A"]')!;
  assert.equal(elementOf(page, passageOf(box)!), box);
  const bar = passageOf(page.querySelector("[data-genui-part^=Tue]")!)!;
  const wrong = { ...bar, path: [{ name: "Chart 2" }, { name: "Tue, trips: 8" }] };
  assert.equal(elementOf(page, wrong), page.querySelector("[data-genui-card]"), "not a part of the same name in another chart");
});
