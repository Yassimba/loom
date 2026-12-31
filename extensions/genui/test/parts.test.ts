import assert from "node:assert/strict";
import { it } from "node:test";
import { JSDOM } from "jsdom";
import { nameParts } from "../parts.ts";

const { document } = new JSDOM().window;

/** What another plugin reads as the names around `selector`, once the pointer is on it. */
function namesAt(html: string, selector: string): string[] {
  const card = document.createElement("div");
  card.innerHTML = html;
  const target = card.querySelector(selector)!;
  nameParts(target, card);
  const names: string[] = [];
  for (let part = target.closest("[data-genui-part]"); part; part = part.parentElement?.closest("[data-genui-part]") ?? null)
    names.unshift(part.getAttribute("data-genui-part")!);
  return names;
}

it("names a table cell by its row and column, and not once more by the text in it", () => {
  const table = `<table><thead><tr><th>What</th><th>Price</th></tr></thead><tbody><tr><td>Bread</td><td>4</td></tr><tr><td><p>Milk</p></td><td></td></tr></tbody></table>`;
  assert.deepEqual(namesAt(table, "p"), ["Table", "Row 2", "What: “Milk”"]);
  assert.deepEqual(namesAt(table, "tbody tr:nth-child(2) td:nth-child(2)"), ["Table", "Row 2", "Price: empty"]);
  assert.deepEqual(namesAt(table, "th"), ["Table", "Header", "“What”"]);
});

it("tells parts apart that look the same", () => {
  assert.deepEqual(namesAt("<button>Choose</button><button>Choose</button><button>Skip</button>", "button:nth-child(2)"), ["Button “Choose” (2 of 2)"]);
  assert.deepEqual(namesAt("<button>Choose</button><button>Skip</button>", "button:nth-child(2)"), ["Button “Skip”"]);
  assert.deepEqual(namesAt('<div data-genui-chart="Sankey"></div><div data-genui-chart="Chart"></div><div data-genui-chart="Chart"><svg></svg></div>', "svg"), [
    "Chart 2",
  ]);
});

it("names notes on a screenshot, list items and what fills a button", () => {
  const screenshot = `<div data-genui-screenshot><button aria-pressed="false" aria-label="1. The start"></button></div>`;
  assert.deepEqual(namesAt(screenshot, "button"), ["Screenshot", "Note “1. The start”"]);
  assert.deepEqual(namesAt("<ul><li>one</li><li>two</li></ul>", "li:nth-child(2)"), ["List", "Item 2 “two”"]);
  assert.deepEqual(namesAt(`<div class="openui-intelligent-pressable" role="button"><p class="openui-intelligent-text">Tent</p></div>`, "p"), [
    "Option “Tent”",
  ]);
});

it("leaves out what has no name", () => assert.deepEqual(namesAt("<div><span></span></div>", "span"), []));
