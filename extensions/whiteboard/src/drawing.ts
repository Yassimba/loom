// What the agent draws and changes, as Excalidraw's elements. Excalidraw itself wraps the words, puts them in their shape
// and attaches the arrows: `vendor/element.js` is that part of it, which works without a page.
import { measureText, newTextElement, redrawTextBoundingBox, Scene, setCustomTextMetricsProvider, updateBoundElements, wrapText } from "../vendor/element.js";
import {
  around,
  assigned,
  type Box,
  boxOf,
  COLORS,
  type Color,
  centre,
  covers,
  type Element,
  edited,
  inOrder,
  isHost,
  NOTE_SIZE,
  newElement,
  newNote,
  type Point,
  type Work,
  within,
} from "./elements.ts";

const NUNITO = 6;
/** The space between an arrow and what it is attached to. */
const GAP = 6;
const NOTE_WORDS = { most: 28, least: 12, padding: 10 };

// The agent's tools have no page to measure text in. These widths are estimates, which a page measures again
// (`customData.estimated`).
setCustomTextMetricsProvider({ getLineWidth: (text, font) => [...text].reduce((sum, char) => sum + charWidth(char), 0) * Number.parseFloat(font) });
function charWidth(char: string): number {
  if (char.codePointAt(0)! > 0x2e80) return 1;
  if (/[iljtf.,'|!:;()\s]/.test(char)) return 0.3;
  if (/[mwMW@%]/.test(char)) return 0.88;
  return /[A-Z]/.test(char) ? 0.68 : 0.56;
}

export type Item =
  | {
      readonly kind: "note";
      readonly id?: string;
      readonly x: number;
      readonly y: number;
      readonly text: string;
      readonly color?: Color;
      readonly w?: number;
      readonly h?: number;
      readonly sessions?: readonly string[];
    }
  | {
      readonly kind: "rectangle" | "ellipse" | "diamond";
      readonly id?: string;
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly text?: string;
      readonly color?: Color;
      readonly sessions?: readonly string[];
    }
  | {
      readonly kind: "text";
      readonly id?: string;
      readonly x: number;
      readonly y: number;
      readonly text: string;
      readonly size?: number;
      readonly w?: number;
      readonly color?: Color;
    }
  | {
      readonly kind: "arrow";
      readonly id?: string;
      readonly from: string | Point;
      readonly to: string | Point;
      readonly text?: string;
      readonly heads?: "none" | "end" | "both";
      readonly dashed?: boolean;
      readonly color?: Color;
    }
  | {
      readonly kind: "triangle";
      readonly id?: string;
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly color?: Color;
    }
  | {
      readonly kind: "line";
      readonly id?: string;
      readonly points: readonly Point[];
      readonly closed?: boolean;
      readonly dashed?: boolean;
      readonly color?: Color;
    }
  | {
      readonly kind: "frame";
      readonly id?: string;
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly text: string;
      readonly sessions?: readonly string[];
    };

export type Change = Work & {
  readonly id: string;
  readonly x?: number;
  readonly y?: number;
  readonly w?: number;
  readonly h?: number;
  readonly text?: string;
  readonly color?: Color;
};

/** A mistake in what the agent asked for: a code that stays, then what to do instead. */
export class ItemError extends Error {
  constructor(code: "id_taken" | "no_item" | "no_arrow_to_line" | "no_text_in_line" | "no_sessions_on_line" | "attached", message: string) {
    super(`${code}: ${message}`);
  }
}

/** `elements` for Excalidraw to change: it does so in place, so in copies. */
const sceneOf = (elements: readonly Element[]) => new Scene(inOrder(elements).map((one) => ({ ...one })));

/** What is new or other in `scene` than in `elements`: however often it changed, one edit of each. */
function edits(scene: Scene, elements: readonly Element[]): Element[] {
  const before = new Map(elements.map((one) => [one.id, one]));
  return scene.getElementsIncludingDeleted().flatMap((one: Element) => {
    const old = before.get(one.id);
    return old?.version === one.version ? [] : [edited({ ...one, version: old?.version ?? 0 }, {})];
  });
}

/** `items` as new elements above everything in `elements`, and the elements already there that they change. */
export function drawn(items: readonly Item[], elements: readonly Element[]): { elements: Element[]; ids: string[] } {
  const scene = sceneOf(elements);
  const all = items.map((item) => ({ id: item.id ?? crypto.randomUUID(), item }));
  // Arrows last: they may name anything drawn by the same call.
  for (const { id, item } of all.toSorted((a, b) => Number(a.item.kind === "arrow") - Number(b.item.kind === "arrow"))) {
    if (scene.getElement(id))
      throw new ItemError("id_taken", `the board already has an item "${id}". Leave the id out or choose another, or use change on that item.`);
    const element = { ...elementOf(item, scene), id };
    scene.insertElement(element);
    if (item.kind === "arrow") {
      for (const host of new Set([item.from, item.to])) if (typeof host === "string") attach(scene, scene.getElement(host), element);
      route(scene, element);
    }
    if (item.kind === "text" && item.w !== undefined) redrawTextBoundingBox(element, null, scene);
    if (item.kind !== "text" && item.kind !== "frame" && "text" in item && item.text) write(scene, element, item.text);
  }
  // What lies in a new frame belongs to it, and moves with it.
  for (const { id, item } of all) {
    if (item.kind !== "frame") continue;
    const frame = scene.getElement(id);
    for (const one of scene.getNonDeletedElements())
      if (one.type !== "frame" && one.frameId === null && within(centre(boxOf(one)), frame)) scene.mutateElement(one, { frameId: id });
  }
  return { elements: edits(scene, elements), ids: all.map(({ id }) => id) };
}

/** `item` as an element, still without the words in it. */
function elementOf(item: Item, scene: Scene): Element {
  if (item.kind === "arrow") return arrowOf(item, scene);
  if (item.kind === "line") return lineThrough(item.closed ? [...item.points, item.points[0]!] : item.points, item);
  if (item.kind === "text") {
    const { x, y, text, size = 20, w, color = "black" } = item;
    const look = { strokeColor: COLORS[color].stroke, fontSize: size, fontFamily: NUNITO, customData: { estimated: true } };
    const element = newTextElement({ ...newElement("text", { x, y, width: 0, height: 0 }, look), text, autoResize: w === undefined });
    return w === undefined ? element : { ...element, width: w };
  }
  const box = { x: item.x, y: item.y, width: item.w ?? NOTE_SIZE, height: item.h ?? NOTE_SIZE };
  const customData = "sessions" in item && item.sessions?.length ? { sessions: item.sessions } : {};
  if (item.kind === "note") return newNote(box, item.color, customData);
  if (item.kind === "frame") return newElement("frame", box, { name: item.text, strokeColor: "#bbb", customData });
  if (item.kind === "triangle") {
    const { x, y, w, h } = item;
    const top = { x: x + w / 2, y };
    return lineThrough([top, { x: x + w, y: y + h }, { x, y: y + h }, top], item);
  }
  const color = item.color ? COLORS[item.color] : { stroke: COLORS.black.stroke, fill: "transparent" };
  const roundness = item.kind === "rectangle" ? { type: 3 } : item.kind === "diamond" ? { type: 2 } : null;
  return newElement(item.kind, box, { strokeColor: color.stroke, backgroundColor: color.fill, roundness, customData });
}

/** A line through `corners`; one that ends where it starts is a shape with a fill. */
function lineThrough(corners: readonly Point[], { color, dashed }: { readonly color?: Color; readonly dashed?: boolean }): Element {
  const first = corners[0]!;
  const last = corners.at(-1)!;
  const look = COLORS[color ?? "black"];
  const line = linear("line", first, corners, {
    strokeStyle: dashed ? "dashed" : "solid",
    strokeColor: look.stroke,
    backgroundColor: color && corners.length > 3 && first.x === last.x && first.y === last.y ? look.fill : "transparent",
  });
  const { width, height } = boxOf(line);
  return { ...line, width, height };
}

/** An arrow from middle to middle: `route` takes its ends back to the edges. */
function arrowOf({ from, to, heads = "end", dashed, color = "black" }: Extract<Item, { kind: "arrow" }>, scene: Scene): Element {
  const end = (where: string | Point) => {
    if (typeof where !== "string") return { point: where, binding: null };
    const host = scene.getNonDeletedElement(where);
    if (!host) throw new ItemError("no_item", `there is no item "${where}" for an arrow to go to. look gives the ids.`);
    if (!isHost(host))
      throw new ItemError("no_arrow_to_line", `"${where}" is a line, a triangle or a drawing, which holds no arrow. Give the arrow a point { x, y } there.`);
    return { point: centre(host), binding: { elementId: where, focus: 0, gap: GAP } };
  };
  const [start, stop] = [end(from), end(to)];
  return linear("arrow", start.point, [start.point, stop.point], {
    startBinding: start.binding,
    endBinding: stop.binding,
    startArrowhead: heads === "both" ? "arrow" : null,
    endArrowhead: heads === "none" ? null : "arrow",
    elbowed: false,
    strokeStyle: dashed ? "dashed" : "solid",
    strokeColor: COLORS[color].stroke,
  });
}

const linear = (type: "line" | "arrow", at: Point, corners: readonly Point[], look: Partial<Element>) =>
  newElement(
    type,
    { x: at.x, y: at.y, width: 0, height: 0 },
    {
      points: corners.map(({ x, y }) => [x - at.x, y - at.y] as const),
      lastCommittedPoint: null,
      startBinding: null,
      endBinding: null,
      startArrowhead: null,
      endArrowhead: null,
      ...look,
    },
  );

const attach = (scene: Scene, host: Element, { id, type }: Element) =>
  scene.mutateElement(host, { boundElements: [...(host.boundElements ?? []), { id, type: type as "arrow" | "text" }] });

/** Draws `arrow` anew between what it is attached to; a loose end stays where it is. */
function route(scene: Scene, arrow: Element) {
  const [start, end] = [arrow.startBinding, arrow.endBinding].map((binding) => (binding ? scene.getNonDeletedElement(binding.elementId) : null));
  if (start === end) return;
  const { x, y, points = [] } = arrow;
  if (!arrow.elbowed && points.length === 2) {
    // From middle to middle, whatever it was: Excalidraw goes on from there.
    const from = start ? centre(start) : { x, y };
    const to = end ? centre(end) : { x: x + points[1]![0], y: y + points[1]![1] };
    if (from.x === to.x && from.y === to.y) return;
    scene.mutateElement(arrow, {
      ...from,
      points: [
        [0, 0],
        [to.x - from.x, to.y - from.y],
      ],
    });
  }
  // Only this arrow: the others on these items stay as they are.
  for (const host of [start, end]) if (host) updateBoundElements({ ...host, boundElements: [{ id: arrow.id, type: "arrow" }] }, scene);
}

const wordsIn = (scene: Scene, host: Element): Element | null => {
  const id = host.boundElements?.find(({ type }) => type === "text")?.id;
  return id === undefined ? null : scene.getNonDeletedElement(id);
};

/** Puts `text` in the middle of `host`, in the look its words had. A note's words shrink to fit, as on paper; another shape grows. */
function write(scene: Scene, host: Element, text: string) {
  let words = wordsIn(scene, host);
  if (!words) {
    const middle = { textAlign: "center", verticalAlign: "middle", containerId: host.id, frameId: host.frameId };
    const look = { ...middle, fontSize: host.type === "arrow" ? 16 : 20, fontFamily: NUNITO };
    words = newTextElement({ ...newElement("text", { x: 0, y: 0, width: 0, height: 0 }, look), text }) as Element;
    scene.insertElement(words);
    attach(scene, host, words);
  }
  const fontSize = host.customData?.note ? noteSize(host, text, words.lineHeight as number) : words.fontSize;
  scene.mutateElement(words, { text, originalText: text, fontSize, customData: { ...words.customData, estimated: true } });
  redrawTextBoundingBox(words, host, scene);
}

function noteSize({ width, height }: Element, text: string, lineHeight: number): number {
  const { most, least, padding } = NOTE_WORDS;
  for (let size = most; size > least; size -= 2) {
    const font = `${size}px Nunito`;
    if (measureText(wrapText(text, font, width - padding), font, lineHeight).height <= height - padding) return size;
  }
  return least;
}

/** The elements that `changes` give anew: the named ones, and the words, arrows and framed items that follow them. */
export function changed(changes: readonly Change[], elements: readonly Element[]): Element[] {
  const scene = sceneOf(elements);
  const moved = new Set<string>();
  const shift = (one: Element, dx: number, dy: number) => {
    scene.mutateElement(one, { x: one.x + dx, y: one.y + dy });
    moved.add(one.id);
  };
  for (const change of changes) {
    const { id, x, y, w, h, text } = change;
    const one: Element | null = scene.getNonDeletedElement(id);
    if (!one) throw new ItemError("no_item", `there is no item "${id}". look gives the ids.`);
    refuse(change, one);
    const box = boxOf(one);
    const [dx, dy] = [(x ?? box.x) - box.x, (y ?? box.y) - box.y];
    const resized = w !== undefined || h !== undefined;
    if (dx || dy) {
      if (one.type === "frame") for (const inside of scene.getNonDeletedElements()) if (inside.frameId === id) shift(inside, dx, dy);
      const words = wordsIn(scene, one);
      if (words) shift(words, dx, dy);
      shift(one, dx, dy);
    }
    if (resized) scene.mutateElement(one, one.points ? stretched(one, w, h) : { width: w, height: h });
    if (change.color) scene.mutateElement(one, painted(one, COLORS[change.color]));
    if (change.sessions || change.task !== undefined) scene.mutateElement(one, { customData: assigned(one, change).customData });
    if (one.type === "frame") scene.mutateElement(one, { name: text });
    else if (one.type !== "text") {
      const words = text ?? (resized ? wordsIn(scene, one)?.originalText : undefined);
      if (words !== undefined) write(scene, one, words);
    } else if (text !== undefined || w !== undefined) {
      const originalText = text ?? one.originalText ?? "";
      const autoResize = one.autoResize !== false && w === undefined;
      scene.mutateElement(one, { text: originalText, originalText, autoResize, customData: { ...one.customData, estimated: true } });
      redrawTextBoundingBox(one, null, scene);
    }
    // Also a shape that grew with its words.
    if (one.width !== box.width || one.height !== box.height) moved.add(id);
  }
  for (const one of scene.getNonDeletedElements())
    if (one.type === "arrow" && [one.startBinding, one.endBinding].some((binding) => binding && moved.has(binding.elementId))) route(scene, one);
  return edits(scene, elements);
}

/** Throws what `one` can't do of `change`. */
function refuse({ id, x, y, w, h, text, sessions, task }: Change, one: Element) {
  if ((one.startBinding || one.endBinding) && [x, y, w, h].some((value) => value !== undefined))
    throw new ItemError("attached", `"${id}" is an arrow between items. Move those, and it follows.`);
  if (one.type === "line" && text)
    throw new ItemError("no_text_in_line", `"${id}" is a line or a triangle, which holds no text. Draw a text item over it with overlap: true.`);
  if ((sessions || task) && !isHost(one))
    throw new ItemError("no_sessions_on_line", `"${id}" is a line or a drawing. Put the sessions on a shape, a note or a frame.`);
}

/** A line in a box of another size, whose corner stays. */
function stretched(line: Element, w: number | undefined, h: number | undefined): Partial<Element> {
  const box = boxOf(line);
  const wide = box.width > 0 ? (w ?? box.width) / box.width : 1;
  const high = box.height > 0 ? (h ?? box.height) / box.height : 1;
  return {
    x: box.x + (line.x - box.x) * wide,
    y: box.y + (line.y - box.y) * high,
    points: line.points!.map(([x, y]) => [x * wide, y * high] as const),
  };
}

/** A note has only a fill, and what is not filled stays so. */
const painted = ({ customData, backgroundColor }: Element, { stroke, fill }: (typeof COLORS)[Color]): Partial<Element> => ({
  ...(customData?.note ? {} : { strokeColor: stroke }),
  ...(customData?.note || backgroundColor !== "transparent" ? { backgroundColor: fill } : {}),
});

/** The elements that erasing `ids` changes: their labels go too, arrows let go, framed items stay. */
export function erased(ids: readonly string[], elements: readonly Element[]): Element[] {
  const gone = new Set(ids);
  for (const one of elements) if (one.containerId && gone.has(one.containerId)) gone.add(one.id);
  return elements.flatMap((one) => {
    if (one.isDeleted) return [];
    if (gone.has(one.id)) return [edited(one, { isDeleted: true })];
    const patch: { -readonly [K in keyof Element]?: Element[K] } = {};
    if (one.startBinding && gone.has(one.startBinding.elementId)) patch.startBinding = null;
    if (one.endBinding && gone.has(one.endBinding.elementId)) patch.endBinding = null;
    if (one.frameId && gone.has(one.frameId)) patch.frameId = null;
    if (one.boundElements?.some(({ id }) => gone.has(id))) patch.boundElements = one.boundElements.filter(({ id }) => !gone.has(id));
    return Object.keys(patch).length === 0 ? [] : [edited(one, patch)];
  });
}

/** The space kept around a drawing that moves to a free place. */
const MARGIN = 60;

/**
 * `items` where they were asked for, or, when they would cover something there, all of them moved to the nearest free
 * place: near `screen`, what a person looks at, if there is one. Being in a frame or around something is not covering it.
 */
export function placed(items: readonly Item[], elements: readonly Element[], screen: Box | undefined): { items: readonly Item[]; moved: boolean } {
  const there = elements.filter(({ isDeleted, containerId }) => !isDeleted && !containerId);
  const known = new Set(elements.map(({ id }) => id));
  const mine = drawn(items, elements).elements.filter(({ id, containerId }) => !known.has(id) && !containerId);
  const solid = (all: readonly Element[]) => all.filter(({ type }) => type !== "frame" && type !== "arrow").map(boxOf);
  const taken = solid(there);
  if (!solid(mine).some((box) => taken.some((other) => covers(box, other)))) return { items, moved: false };
  const all = around(mine.map(boxOf));
  const wanted = screen ? { x: screen.x + (screen.width - all.width) / 2, y: screen.y + (screen.height - all.height) / 2 } : all;
  const others = there.map(boxOf);
  const places = others.flatMap((box) => {
    const [left, right] = [box.x - all.width - MARGIN, box.x + box.width + MARGIN];
    const [top, bottom] = [box.y - all.height - MARGIN, box.y + box.height + MARGIN];
    return [left, right]
      .flatMap((x) => [wanted.y, box.y].map((y) => ({ x, y })))
      .concat([top, bottom].flatMap((y) => [wanted.x, box.x].map((x) => ({ x, y }))));
  });
  const far = ({ x, y }: Point) => Math.hypot(x - wanted.x, y - wanted.y);
  const free = [wanted, ...places]
    .sort((a, b) => far(a) - far(b))
    .find(({ x, y }) => {
      const room = { x: x - MARGIN + 1, y: y - MARGIN + 1, width: all.width + 2 * MARGIN - 2, height: all.height + 2 * MARGIN - 2 };
      return !others.some((box) => covers(room, box));
    })!;
  const [dx, dy] = [Math.round(free.x - all.x), Math.round(free.y - all.y)];
  return { items: items.map((item) => shifted(item, dx, dy)), moved: true };
}

function shifted(item: Item, dx: number, dy: number): Item {
  const by = ({ x, y }: Point) => ({ x: x + dx, y: y + dy });
  if (item.kind === "line") return { ...item, points: item.points.map(by) };
  if (item.kind !== "arrow") return { ...item, ...by(item) };
  const end = (where: string | Point) => (typeof where === "string" ? where : by(where));
  return { ...item, from: end(item.from), to: end(item.to) };
}
