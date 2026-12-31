import { ID_MAX, oneLine, PATH_MAX, type Thing } from "./contract.ts";
import { entryOf, type Passage, ROW, shownText } from "./passage.ts";

export const STEPS = "[data-transcript-steps]";
const PLACE = `${ROW}, [data-step]`;
const EXCERPT_MAX = 300;
const PART_MAX = 200;
const SELECTORS: Record<Thing, string> = {
  answer: '[data-transcript-answer="final"]',
  card: "[data-genui-card]",
  picture: '[data-transcript-image="loaded"]',
  diagram: '[data-transcript-answer] figure[role="img"][data-state="drawn"]',
};

/** One that failed to load or draw still counts, or the agent would look at another one. */
const COUNTED: Record<Thing, string> = {
  ...SELECTORS,
  picture: "[data-transcript-image]",
  diagram: '[data-transcript-answer] :is(figure[role="img"], [data-state="source"])',
};

const THINGS = Object.keys(SELECTORS) as Thing[];

/** The smallest part, card, picture or diagram that `node` is in. A picture lies behind the button that opens it. */
export const thingAround = (node: Element): Element | undefined =>
  partAround(node) ??
  node.closest("[data-transcript-images] > *")?.querySelector(SELECTORS.picture) ??
  node.closest([SELECTORS.diagram, SELECTORS.card].join()) ??
  undefined;

export const isPart = (element: Element): boolean => element.matches(PART);

/** What `element` is a part of, from the whole thing to `element` itself. */
export function levelsOf(element: Element): readonly Element[] {
  const levels = [element];
  for (let level: Element | undefined = element; level !== undefined && partOf(level) !== undefined; ) {
    level = level.parentElement === null ? undefined : thingAround(level.parentElement);
    if (level !== undefined) levels.unshift(level);
  }
  const [whole = element, ...parts] = levels;
  return parts[0] === undefined ? levels : [whole, ...groupsAround(parts[0]), ...parts];
}

/** A diagram draws a group behind its boxes, not around them in the page, so only its place tells what is in it. */
function groupsAround(part: Element): readonly Element[] {
  const inner = part.getBoundingClientRect();
  const holds = (outer: DOMRect) =>
    outer.width * outer.height > inner.width * inner.height &&
    outer.left <= inner.left &&
    outer.top <= inner.top &&
    outer.right >= inner.right &&
    outer.bottom >= inner.bottom;
  return [...(part.closest(SELECTORS.diagram)?.querySelectorAll(".pele-cluster[data-id], .pele-frame") ?? [])]
    .map((group) => ({ group, box: group.getBoundingClientRect() }))
    .filter(({ group, box }) => group !== part && !group.contains(part) && holds(box) && partOf(group) !== undefined)
    .sort((one, other) => other.box.width * other.box.height - one.box.width * one.box.height)
    .map(({ group }) => group);
}

/** GenUI names the parts of a card. A diagram's parts have the id from its source or, like a note, only their text. */
const PART = `${SELECTORS.card} [data-genui-part], ${SELECTORS.diagram} svg :is([data-id], .pele-member, .pele-note, .pele-frame, .pele-legend-item)`;
type Part = NonNullable<Passage["path"]>[number];

function partAround(node: Element): Element | undefined {
  for (let part = node.closest(PART); part; part = part.parentElement?.closest(PART) ?? null) if (partOf(part) !== undefined) return part;
  return undefined;
}

function partOf(element: Element): Part | undefined {
  if (!element.matches(PART)) return undefined;
  const given = element.getAttribute("data-genui-part");
  if (given !== null) return given === "" ? undefined : { name: oneLine(given, PART_MAX) };
  const id = oneLine(element.getAttribute("data-id") ?? "", ID_MAX) || null;
  const text = oneLine(shownText(element).text, PART_MAX);
  if (id === null) return text === "" ? undefined : { name: text };
  // The text of a class holds all its fields, and its id is its name.
  if (element.matches(".pele-class, .pele-entity")) return { id, name: id };
  if (!element.matches(".pele-edge, .pele-edge-label")) return { id, name: text || id };
  const drawing = element.closest("svg")!;
  const labels = [...drawing.querySelectorAll(`.pele-edge-label[data-id="${CSS.escape(id)}"]`)].map((each) => shownText(each).text);
  const label = oneLine(labels.join(" "), PART_MAX) || text;
  const between = endsOf(drawing, id);
  const number = [...drawing.querySelectorAll(".pele-edge[data-id]")].findIndex((each) => each.getAttribute("data-id") === id) + 1;
  if (between === undefined) return { id, name: label || `Arrow ${number}` };
  return { id, name: oneLine(label === "" ? between : `${between} (${label})`, PART_MAX) };
}

/** An arrow's id holds the ids of what it joins, as in `L_A_B_0` or `id_entity-A-0_entity-B-1_0`. */
function endsOf(drawing: Element, arrow: string): string | undefined {
  const id = arrow.replace(/entity-(.+?)-\d+(?=_)/g, "$1");
  const ends = [...drawing.querySelectorAll(":is(.pele-node, .pele-cluster)[data-id]")].map((element) => ({ id: element.getAttribute("data-id")!, element }));
  for (const from of ends)
    for (const to of ends) {
      const start = [`L_${from.id}_${to.id}_`, `id_${from.id}_${to.id}_`].find((each) => id.startsWith(each));
      if (start !== undefined && /^\d+$/.test(id.slice(start.length))) return `${partOf(from.element)?.name} → ${partOf(to.element)?.name}`;
    }
  return undefined;
}

export function passageOf(element: Element): Passage | undefined {
  const row = element.closest(PLACE);
  const [whole = element, ...parts] = levelsOf(element);
  const thing = THINGS.find((each) => whole.matches(SELECTORS[each]));
  if (row === null || thing === undefined) return undefined;
  const path = parts.flatMap((part) => partOf(part) ?? []).slice(-PATH_MAX);
  const alike = [...row.querySelectorAll(COUNTED[thing])];
  const entry = entryOf(row);
  const call = row.getAttribute("data-step") ?? undefined;
  const named = call === undefined ? shownText(whole).text : (row.querySelector("button")?.textContent ?? "");
  const text = oneLine(named, EXCERPT_MAX);
  return {
    from: thing === "answer" || thing === "diagram" ? "answer" : "other",
    thing,
    ...(path.length === 0 ? {} : { path }),
    ...(alike.length > 1 ? { nth: alike.indexOf(whole) + 1 } : {}),
    ...(entry === undefined ? {} : { entry }),
    ...(call === undefined ? {} : { call }),
    start: 0,
    end: text.length,
    before: "",
    text,
    after: "",
  };
}

export function elementOf(transcript: Element, { thing, path = [], nth = 1, entry, call }: Passage): Element | undefined {
  if (thing === undefined) return undefined;
  const row =
    call === undefined
      ? transcript.querySelector(`${ROW}[data-scroll-anchor="entry:${entry}"]`)
      : document.querySelector(`${STEPS} [data-step="${CSS.escape(call)}"]`);
  let found = row?.querySelectorAll(COUNTED[thing])[nth - 1];
  let group: Element | undefined;
  // Stops at the smallest part that is there: a card names its parts only once the pointer was on them.
  for (const step of path) {
    const alike = [...(found?.querySelectorAll(PART) ?? [])].filter((each) => {
      // The id first: to name an arrow takes a look at every box.
      if ((each.getAttribute("data-id") ?? undefined) !== step.id) return false;
      return partOf(each)?.name === step.name;
    });
    // A group holds its boxes only by place, so look for the next step in the whole diagram.
    const next = alike.find((each) => each.matches(".pele-node")) ?? alike[0];
    if (next === undefined) break;
    if (next.matches(".pele-cluster, .pele-frame")) group = next;
    else [found, group] = [next, undefined];
  }
  return group ?? found;
}

/** A diagram's figure is as wide as the message, its drawing is not. */
export const drawnPart = (element: Element): Element => (element.matches(SELECTORS.diagram) && element.querySelector("svg")) || element;

export const lastAnswer = (transcript: Element): Element | undefined => [...transcript.querySelectorAll(SELECTORS.answer)].at(-1);
