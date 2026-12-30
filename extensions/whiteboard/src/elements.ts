// What the agent says ("a note", "an arrow from a to b") as Excalidraw elements, and back. Excalidraw's own converter
// needs a page to measure text in; the agent's tools have none, so widths here are estimates that the page measures
// again (`customData.estimated`).

/** An Excalidraw element: the fields used here. The rest travels along untouched. */
export type Element = {
  readonly id: string;
  readonly type: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly version: number;
  readonly versionNonce: number;
  readonly index: string | null;
  readonly isDeleted: boolean;
  readonly strokeColor: string;
  readonly backgroundColor: string;
  readonly frameId: string | null;
  readonly boundElements: readonly { readonly id: string; readonly type: "arrow" | "text" }[] | null;
  readonly customData?: {
    readonly note?: boolean;
    readonly estimated?: boolean;
    /** The sessions that work on this item: their ids alone, since a name or a status is not everyone's to see. */
    readonly sessions?: readonly string[];
    /** What a new session would do here, once a person starts it. */
    readonly task?: string;
  };
  readonly text?: string;
  readonly originalText?: string;
  readonly fontSize?: number;
  readonly containerId?: string | null;
  readonly autoResize?: boolean;
  readonly name?: string | null;
  readonly points?: readonly (readonly [number, number])[];
  readonly startBinding?: Binding | null;
  readonly endBinding?: Binding | null;
  readonly startArrowhead?: string | null;
  readonly endArrowhead?: string | null;
  readonly elbowed?: boolean;
  readonly [field: string]: unknown;
};
type Binding = { readonly elementId: string; readonly focus: number; readonly gap: number };
export type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
export type Point = { readonly x: number; readonly y: number };

export const COLORS = {
  black: { stroke: "#1e1e1e", fill: "#e9ecef" },
  yellow: { stroke: "#f08c00", fill: "#ffec99" },
  orange: { stroke: "#e8590c", fill: "#ffd8a8" },
  red: { stroke: "#e03131", fill: "#ffc9c9" },
  pink: { stroke: "#c2255c", fill: "#fcc2d7" },
  violet: { stroke: "#6741d9", fill: "#d0bfff" },
  blue: { stroke: "#1971c2", fill: "#a5d8ff" },
  green: { stroke: "#2f9e44", fill: "#b2f2bb" },
} as const;
export type Color = keyof typeof COLORS;
export const COLOR_NAMES = Object.keys(COLORS) as Color[];

export const NOTE_SIZE = 200;
const NUNITO = 6;
const LINE = 1.35;
const PADDING = 5;
const GAP = 6;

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

export type Change = {
  readonly id: string;
  readonly x?: number;
  readonly y?: number;
  readonly w?: number;
  readonly h?: number;
  readonly text?: string;
  readonly color?: Color;
  /** Those it does not name stay. */
  readonly sessions?: { readonly add?: readonly string[]; readonly remove?: readonly string[] };
  /** "" takes it away. */
  readonly task?: string;
};

/** A mistake in what the agent asked for: a code that stays, then what to do instead. */
export class ItemError extends Error {
  constructor(code: "id_taken" | "no_item" | "no_arrow_to_line" | "no_text_in_line" | "no_sessions_on_line" | "attached", message: string) {
    super(`${code}: ${message}`);
  }
}

const random = () => Math.floor(Math.random() * 2 ** 31);
const newId = () => crypto.randomUUID();

/** `element` with `patch`, as an edit that wins from the one it was made on. */
export const edited = (element: Element, patch: Partial<Element>): Element => ({
  ...element,
  ...patch,
  version: element.version + 1,
  versionNonce: random(),
  updated: Date.now(),
});

const base = (type: string, id: string, box: Box, more: Partial<Element>): Element => ({
  id,
  type,
  ...box,
  angle: 0,
  strokeColor: COLORS.black.stroke,
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 0,
  opacity: 100,
  groupIds: [],
  frameId: null,
  index: null,
  roundness: null,
  seed: random(),
  version: 1,
  versionNonce: random(),
  isDeleted: false,
  boundElements: null,
  updated: Date.now(),
  link: null,
  locked: false,
  ...more,
});

function charWidth(char: string): number {
  if (char.codePointAt(0)! > 0x2e80) return 1;
  if (/[iljtf.,'|!:;()\s]/.test(char)) return 0.3;
  if (/[mwMW@%]/.test(char)) return 0.88;
  return /[A-Z]/.test(char) ? 0.68 : 0.56;
}
const widthOf = (text: string, size: number) => [...text].reduce((sum, char) => sum + charWidth(char), 0) * size;

/** `text` broken into lines of at most `width`, a word longer than that broken inside. */
export function wrapped(text: string, size: number, width: number): string {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const joined = line === "" ? word : `${line} ${word}`;
      if (widthOf(joined, size) <= width) {
        line = joined;
        continue;
      }
      if (line !== "") lines.push(line);
      line = "";
      for (const char of word) {
        if (line !== "" && widthOf(line + char, size) > width) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines.join("\n");
}

function measured(text: string, size: number) {
  const lines = text.split("\n");
  return { width: Math.max(1, ...lines.map((line) => widthOf(line, size))), height: lines.length * size * LINE };
}

/** The room a label has inside its shape. */
function room({ type, width, height }: Pick<Element, "type" | "width" | "height">) {
  const share = type === "ellipse" ? Math.SQRT1_2 : type === "diamond" ? 0.5 : 1;
  return { width: Math.max(20, width * share - 2 * PADDING), height: Math.max(20, height * share - 2 * PADDING), share };
}

const centre = ({ x, y, width, height }: Box): Point => ({ x: x + width / 2, y: y + height / 2 });

function textFields(text: string, size: number, more: Partial<Element>): Partial<Element> {
  return {
    fontSize: size,
    fontFamily: NUNITO,
    text,
    originalText: text,
    textAlign: "left",
    verticalAlign: "top",
    containerId: null,
    lineHeight: LINE,
    autoResize: true,
    customData: { estimated: true },
    ...more,
  };
}

/** A line through `corners`; one that ends where it starts is a shape with a fill. */
function lineThrough(corners: readonly Point[], id: string, { color, dashed }: { readonly color?: Color; readonly dashed?: boolean }): Element {
  const first = corners[0]!;
  const last = corners.at(-1)!;
  const points = corners.map(({ x, y }) => [x - first.x, y - first.y] as const);
  const look = COLORS[color ?? "black"];
  const line = base(
    "line",
    id,
    { ...first, width: 0, height: 0 },
    {
      points,
      lastCommittedPoint: null,
      startBinding: null,
      endBinding: null,
      startArrowhead: null,
      endArrowhead: null,
      strokeStyle: dashed ? "dashed" : "solid",
      strokeColor: look.stroke,
      backgroundColor: color && corners.length > 3 && first.x === last.x && first.y === last.y ? look.fill : "transparent",
    },
  );
  const { width, height } = boxOf(line);
  return { ...line, width, height };
}

/** The label `text` in the middle of `host`, and the height `host` needs for it. */
function labelIn(host: Element, text: string, size: number, id: string): { label: Element; height: number } {
  const free = room(host);
  // A note's words shrink to fit it, as on paper; any other shape grows.
  let fits = size;
  if (host.customData?.note) while (fits > 12 && measured(wrapped(text, fits, free.width), fits).height > free.height) fits -= 2;
  const lines = wrapped(text, fits, free.width);
  const area = measured(lines, fits);
  const height = Math.max(host.height, (area.height + 2 * PADDING) / free.share);
  const at = centre({ ...host, height });
  return {
    height,
    label: base(
      "text",
      id,
      { ...area, x: at.x - area.width / 2, y: at.y - area.height / 2 },
      {
        ...textFields(lines, fits, { originalText: text, textAlign: "center", verticalAlign: "middle", containerId: host.id }),
        strokeColor: COLORS.black.stroke,
        frameId: host.frameId,
      },
    ),
  };
}

/** Where the line from the middle of `from` towards `to` leaves the shape `from`, a small gap away. */
export function edge(from: Pick<Element, "type"> & Box, to: Point): Point {
  const middle = centre(from);
  const dx = to.x - middle.x;
  const dy = to.y - middle.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return middle;
  const across = Math.abs(dx) / (from.width / 2 || 1);
  const down = Math.abs(dy) / (from.height / 2 || 1);
  const steps = from.type === "ellipse" ? Math.hypot(across, down) : from.type === "diamond" ? across + down : Math.max(across, down);
  const share = Math.min(1, 1 / steps + GAP / length);
  return { x: middle.x + dx * share, y: middle.y + dy * share };
}

/** `arrow` drawn anew between what it is attached to; a loose end stays where it is. */
function routed(arrow: Element, all: ReadonlyMap<string, Element>): Partial<Element> {
  const points = arrow.points ?? [[0, 0]];
  const last = points.at(-1)!;
  const bound = (binding: Binding | null | undefined) => {
    const host = binding ? all.get(binding.elementId) : undefined;
    return host?.isDeleted ? undefined : host;
  };
  const start = bound(arrow.startBinding);
  const end = bound(arrow.endBinding);
  const loose = { start: { x: arrow.x, y: arrow.y }, end: { x: arrow.x + last[0], y: arrow.y + last[1] } };
  const from = start ? edge(start, end ? centre(end) : loose.end) : loose.start;
  const to = end ? edge(end, start ? centre(start) : loose.start) : loose.end;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const bends: [number, number][] = !arrow.elbowed
    ? []
    : Math.abs(dx) > Math.abs(dy)
      ? [
          [dx / 2, 0],
          [dx / 2, dy],
        ]
      : [
          [0, dy / 2],
          [dx, dy / 2],
        ];
  return {
    x: from.x,
    y: from.y,
    width: Math.abs(dx),
    height: Math.abs(dy),
    points: [[0, 0], ...bends, [dx, dy]],
    ...(arrow.elbowed ? { fixedSegments: null } : {}),
  };
}

const bind = (elementId: string): Binding => ({ elementId, focus: 0, gap: GAP });
const attached = (host: Element, id: string, type: "arrow" | "text"): Partial<Element> => ({ boundElements: [...(host.boundElements ?? []), { id, type }] });

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/** The next whole key after `last` in Excalidraw's order of elements (fractional indexing: a letter for the length, then digits). */
export function indexAfter(last: string | null): string {
  if (last === null) return "a0";
  const head = last[0]!;
  const length = head >= "a" ? head.charCodeAt(0) - 95 : 92 - head.charCodeAt(0);
  const digits = [...last.slice(1, length)];
  for (let at = digits.length - 1; at >= 0; at--) {
    const next = DIGITS.indexOf(digits[at]!) + 1;
    digits[at] = DIGITS[next % 62]!;
    if (next < 62) return head + digits.join("");
  }
  if (head === "Z") return "a0";
  // Every digit was the last one: a longer key, or a shorter one below "a".
  const longer = String.fromCharCode(head.charCodeAt(0) + 1);
  return longer + (head >= "a" ? `${digits.join("")}0` : digits.slice(1).join(""));
}

const working = ({ sessions }: { readonly sessions?: readonly string[] }) => (sessions?.length ? { sessions } : {});

/** Whether sessions can work on `element`: anything with a box of its own. */
const isHost = ({ type, containerId, isDeleted }: Element) => !isDeleted && !containerId && !["arrow", "line", "freedraw"].includes(type);

/** The item at `point` that sessions can work on: the topmost, a frame only where nothing else is. */
export function hostAt(elements: readonly Element[], point: Point): Element | undefined {
  const there = elements.filter((one) => isHost(one) && within(point, boxOf(one)));
  return there.findLast(({ type }) => type !== "frame") ?? there.at(-1);
}

/**
 * An item that sessions work on, or that waits for one, as the layer over the board draws it: `corner` is how far, as a
 * share of its size, its outline is from the corner of its box; `bare`: a box without words and with nothing on it, which
 * then says whose it is.
 */
export type Worked = Box & {
  readonly id: string;
  readonly sessions: readonly string[];
  readonly corner: number;
  readonly bare: boolean;
  readonly title: string;
  readonly task?: string;
};

export function worked(elements: readonly Element[]): Worked[] {
  return elements.flatMap((one, at) => {
    const { sessions = [], task } = one.customData ?? {};
    if ((sessions.length === 0 && !task) || !isHost(one)) return [];
    const corner = one.type === "ellipse" ? (1 - Math.SQRT1_2) / 2 : one.type === "diamond" ? 0.25 : 0;
    const label = one.boundElements?.find(({ type }) => type === "text")?.id;
    const words = one.type === "text" ? one : elements.find(({ id }) => id === label);
    const title = (one.type === "frame" ? one.name : (words?.originalText ?? words?.text)) ?? "";
    const box = boxOf(one);
    // The layer is over the whole board: a name in a box that holds or is under other items would float over those.
    const bare = one.type === "rectangle" && title === "" && !elements.slice(at + 1).some((other) => isHost(other) && covers(box, boxOf(other)));
    return [{ id: one.id, ...box, sessions, corner, bare, title, ...(task ? { task } : {}) }];
  });
}

/** `items` as new elements above everything in `elements`, and the elements already there that they change. */
export function drawn(items: readonly Item[], elements: readonly Element[]): { elements: Element[]; ids: string[] } {
  const all = new Map(elements.map((element) => [element.id, element]));
  const touched = new Set<string>();
  const put = (element: Element) => {
    all.set(element.id, element);
    touched.add(element.id);
  };
  const patch = (id: string, fields: Partial<Element>) => {
    const old = all.get(id)!;
    put(touched.has(id) ? { ...old, ...fields } : edited(old, fields));
  };
  let index = elements.reduce<string | null>((top, one) => (one.index !== null && (top === null || one.index > top) ? one.index : top), null);
  const add = (element: Element) => {
    index = indexAfter(index);
    put({ ...element, index });
  };
  const label = (host: Element, text: string | undefined, size: number) => {
    if (!text) return add(host);
    const made = labelIn(host, text, size, newId());
    add({ ...host, height: made.height, ...attached(host, made.label.id, "text") });
    add(made.label);
  };
  const ids = items.map((item) => {
    const id = item.id ?? newId();
    if (all.has(id)) throw new ItemError("id_taken", `the board already has an item "${id}". Leave the id out or choose another, or use change on that item.`);
    if (item.kind === "note") {
      const color = COLORS[item.color ?? "yellow"].fill;
      const box = { x: item.x, y: item.y, width: item.w ?? NOTE_SIZE, height: item.h ?? NOTE_SIZE };
      label(base("rectangle", id, box, { strokeColor: "transparent", backgroundColor: color, customData: { note: true, ...working(item) } }), item.text, 28);
    } else if (item.kind === "text") {
      const size = item.size ?? 20;
      const lines = item.w === undefined ? item.text : wrapped(item.text, size, item.w);
      const area = measured(lines, size);
      const color = COLORS[item.color ?? "black"].stroke;
      const fields = textFields(lines, size, { originalText: item.text, autoResize: item.w === undefined, strokeColor: color });
      add(base("text", id, { x: item.x, y: item.y, ...area, ...(item.w === undefined ? {} : { width: item.w }) }, fields));
    } else if (item.kind === "frame") {
      add(base("frame", id, { x: item.x, y: item.y, width: item.w, height: item.h }, { name: item.text, strokeColor: "#bbb", customData: working(item) }));
    } else if (item.kind === "triangle") {
      const { x, y, w, h } = item;
      const top = { x: x + w / 2, y };
      add(lineThrough([top, { x: x + w, y: y + h }, { x, y: y + h }, top], id, item));
    } else if (item.kind === "line") {
      add(lineThrough(item.closed ? [...item.points, item.points[0]!] : item.points, id, item));
    } else if (item.kind !== "arrow") {
      const color = item.color ? COLORS[item.color] : { stroke: COLORS.black.stroke, fill: "transparent" };
      const box = { x: item.x, y: item.y, width: item.w, height: item.h };
      const round = item.kind === "rectangle" ? { type: 3 } : item.kind === "diamond" ? { type: 2 } : null;
      label(base(item.kind, id, box, { strokeColor: color.stroke, backgroundColor: color.fill, roundness: round, customData: working(item) }), item.text, 20);
    }
    return id;
  });
  // Arrows last: they may name anything drawn by the same call.
  for (const [at, item] of items.entries()) {
    if (item.kind !== "arrow") continue;
    const id = ids[at]!;
    const end = (where: string | Point) => {
      if (typeof where !== "string") return { point: where, binding: null };
      const host = all.get(where);
      if (!host || host.isDeleted) throw new ItemError("no_item", `there is no item "${where}" for an arrow to go to. look gives the ids.`);
      if (host.type === "arrow" || host.type === "line")
        throw new ItemError("no_arrow_to_line", `"${where}" is a line or a triangle, which holds no arrow. Give the arrow a point { x, y } there.`);
      return { point: centre(host), binding: bind(where) };
    };
    const from = end(item.from);
    const to = end(item.to);
    const heads = item.heads ?? "end";
    const loose = base(
      "arrow",
      id,
      { ...from.point, width: 0, height: 0 },
      {
        points: [
          [0, 0],
          [to.point.x - from.point.x, to.point.y - from.point.y],
        ],
        lastCommittedPoint: null,
        startBinding: from.binding,
        endBinding: to.binding,
        startArrowhead: heads === "both" ? "arrow" : null,
        endArrowhead: heads === "none" ? null : "arrow",
        elbowed: false,
        strokeStyle: item.dashed ? "dashed" : "solid",
        strokeColor: COLORS[item.color ?? "black"].stroke,
      },
    );
    const arrow = { ...loose, ...routed(loose, all) };
    for (const host of new Set([item.from, item.to])) if (typeof host === "string") patch(host, attached(all.get(host)!, id, "arrow"));
    if (!item.text) add(arrow);
    else {
      const name = arrowLabel(arrow, item.text, newId());
      add({ ...arrow, ...attached(arrow, name.id, "text") });
      add(name);
    }
  }
  // What lies in a new frame belongs to it, and moves with it.
  for (const [at, item] of items.entries()) {
    if (item.kind !== "frame") continue;
    const frame = all.get(ids[at]!)!;
    for (const one of [...all.values()])
      if (one.type !== "frame" && one.frameId === null && !one.isDeleted && within(centreOf(one), frame)) patch(one.id, { frameId: frame.id });
  }
  return { elements: [...touched].map((id) => all.get(id)!), ids };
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

/** Whether two boxes share room; touching is not sharing. */
const covers = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function around(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y };
}

const within = ({ x, y }: Point, box: Box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

/** The box an element covers: a line's `x` and `y` are its start, not its corner. */
export function boxOf(element: Element): Box {
  if (!element.points) return { x: element.x, y: element.y, width: element.width, height: element.height };
  const xs = element.points.map(([x]) => element.x + x);
  const ys = element.points.map(([, y]) => element.y + y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
const centreOf = (element: Element) => centre(boxOf(element));

function arrowLabel(arrow: Element, text: string, id: string): Element {
  const size = 16;
  const lines = wrapped(text, size, Math.max(11 * size, 0.7 * Math.max(arrow.width, arrow.height)));
  const area = measured(lines, size);
  const at = centreOf(arrow);
  return base(
    "text",
    id,
    { ...area, x: at.x - area.width / 2, y: at.y - area.height / 2 },
    {
      ...textFields(lines, size, { originalText: text, textAlign: "center", verticalAlign: "middle", containerId: arrow.id }),
      frameId: arrow.frameId,
    },
  );
}

const sessionsAfter = ({ customData }: Element, { add = [], remove = [] }: NonNullable<Change["sessions"]>): string[] =>
  [...new Set([...(customData?.sessions ?? []), ...add])].filter((one) => !remove.includes(one));

function dataAfter(old: Element, { sessions, task }: Change): Element["customData"] {
  const { task: before, ...rest } = old.customData ?? {};
  const now = task ?? before;
  return { ...rest, ...(sessions ? { sessions: sessionsAfter(old, sessions) } : {}), ...(now ? { task: now } : {}) };
}

/** The elements that `changes` give anew: the named ones, and the labels, arrows and framed items that follow them. */
export function changed(changes: readonly Change[], elements: readonly Element[]): Element[] {
  const all = new Map(elements.map((element) => [element.id, element]));
  const touched = new Set<string>();
  const patch = (id: string, fields: Partial<Element>) => {
    const old = all.get(id);
    if (!old || old.isDeleted) return;
    all.set(id, touched.has(id) ? { ...old, ...fields } : edited(old, fields));
    touched.add(id);
  };
  const labelOf = (host: Element) => {
    const id = host.boundElements?.find(({ type }) => type === "text")?.id;
    const label = id === undefined ? undefined : all.get(id);
    return label?.isDeleted ? undefined : label;
  };
  const moved = new Set<string>();
  const shift = (id: string, dx: number, dy: number) => {
    const one = all.get(id)!;
    patch(id, { x: one.x + dx, y: one.y + dy });
    moved.add(id);
  };
  let top = elements.reduce<string | null>((most, { index }) => (index !== null && (most === null || index > most) ? index : most), null);
  for (const change of changes) {
    const old = all.get(change.id);
    if (!old || old.isDeleted) throw new ItemError("no_item", `there is no item "${change.id}". look gives the ids.`);
    const line = old.points !== undefined;
    if (line && [change.x, change.y, change.w, change.h].some((value) => value !== undefined) && (old.startBinding || old.endBinding))
      throw new ItemError("attached", `"${change.id}" is an arrow between items. Move those, and it follows.`);
    if (old.type === "line" && change.text)
      throw new ItemError("no_text_in_line", `"${change.id}" is a line or a triangle, which holds no text. Draw a text item over it with overlap: true.`);
    if ((change.sessions || change.task) && !isHost(old))
      throw new ItemError("no_sessions_on_line", `"${change.id}" is a line or a drawing. Put the sessions on a shape, a note or a frame.`);
    // Of a line, `x` and `y` are where it starts, which need not be the corner of its box.
    const box = boxOf(old);
    const wide = line && box.width > 0 ? (change.w ?? box.width) / box.width : 1;
    const high = line && box.height > 0 ? (change.h ?? box.height) / box.height : 1;
    const dx = (change.x ?? box.x) - box.x + (old.x - box.x) * (wide - 1);
    const dy = (change.y ?? box.y) - box.y + (old.y - box.y) * (high - 1);
    if (old.type === "frame" && (dx || dy)) for (const one of [...all.values()]) if (one.frameId === old.id && !one.isDeleted) shift(one.id, dx, dy);
    const look = change.color && COLORS[change.color];
    const filled = old.customData?.note || old.backgroundColor !== "transparent";
    patch(old.id, {
      x: old.x + dx,
      y: old.y + dy,
      ...(line
        ? { points: old.points!.map(([x, y]) => [x * wide, y * high] as const), width: old.width * wide, height: old.height * high }
        : { width: change.w ?? old.width, height: change.h ?? old.height }),
      ...(look && !old.customData?.note ? { strokeColor: look.stroke } : {}),
      ...(look && filled ? { backgroundColor: look.fill } : {}),
      ...(change.sessions || change.task !== undefined ? { customData: dataAfter(old, change) } : {}),
    });
    moved.add(old.id);
    const now = all.get(old.id)!;
    if (now.type === "text" && !now.containerId) {
      if (change.text === undefined && change.w === undefined) continue;
      const words = change.text ?? now.originalText ?? now.text ?? "";
      const own = now.autoResize !== false && change.w === undefined;
      const size = now.fontSize ?? 20;
      const lines = own ? words : wrapped(words, size, now.width);
      const area = measured(lines, size);
      patch(now.id, {
        text: lines,
        originalText: words,
        autoResize: own,
        height: area.height,
        width: own ? area.width : now.width,
        customData: { ...now.customData, estimated: true },
      });
      continue;
    }
    if (now.type === "frame") {
      if (change.text !== undefined) patch(now.id, { name: change.text });
      continue;
    }
    const label = labelOf(now);
    if (!line && change.text === undefined && change.w === undefined && change.h === undefined) {
      // Its words stay as they were measured.
      if (label && (dx || dy)) patch(label.id, { x: label.x + dx, y: label.y + dy });
      continue;
    }
    const words = change.text ?? label?.originalText;
    if (words === undefined || line) {
      if (line && change.text !== undefined) relabel(now, label, arrowLabel(now, change.text, label?.id ?? newId()));
      continue;
    }
    const made = labelIn(now, words, now.customData?.note ? 28 : (label?.fontSize ?? 20), label?.id ?? newId());
    patch(now.id, { height: made.height });
    relabel(all.get(now.id)!, label, made.label);
  }
  /** Puts `next` in place of the words of `host`: their place and size, but the look a person gave them. */
  function relabel(host: Element, label: Element | undefined, next: Element) {
    if (label) {
      const { x, y, width, height, text, originalText, fontSize, customData } = next;
      patch(label.id, { x, y, width, height, text, originalText, fontSize, customData });
      return;
    }
    top = indexAfter(top);
    all.set(next.id, { ...next, index: top });
    touched.add(next.id);
    patch(host.id, attached(host, next.id, "text"));
  }
  for (const arrow of [...all.values()]) {
    if (arrow.type !== "arrow" || arrow.isDeleted) continue;
    if (![arrow.startBinding?.elementId, arrow.endBinding?.elementId].some((id) => id !== undefined && moved.has(id))) continue;
    patch(arrow.id, routed(arrow, all));
    const now = all.get(arrow.id)!;
    const label = labelOf(now);
    if (label) patch(label.id, { x: centreOf(now).x - label.width / 2, y: centreOf(now).y - label.height / 2 });
  }
  return [...touched].map((id) => all.get(id)!);
}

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

/** An item as the agent reads it. */
export type Shown = {
  readonly id: string;
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly text?: string;
  readonly color?: string;
  readonly from?: string;
  readonly to?: string;
  readonly frame?: string;
  readonly sessions?: string[];
  readonly task?: string;
};

/** Three corners and back to the first: also one that a person drew. */
const isTriangle = ({ type, points }: Element) => type === "line" && points?.length === 4 && points[0]![0] === points[3]![0] && points[0]![1] === points[3]![1];

const nameOf = (element: Element) => {
  const at = element.customData?.note || (element.strokeColor === "transparent" && element.backgroundColor !== "transparent") ? "fill" : "stroke";
  const value = at === "fill" ? element.backgroundColor : element.strokeColor;
  return COLOR_NAMES.find((name) => COLORS[name][at] === value) ?? value;
};

/** `elements` as the agent reads them: a label's words with their shape, not apart. */
export function shown(elements: readonly Element[], region?: Box): Shown[] {
  const live = elements.filter(({ isDeleted }) => !isDeleted);
  const labels = new Map(live.flatMap((one) => (one.containerId ? [[one.containerId, one.originalText ?? one.text ?? ""] as const] : [])));
  return live
    .filter((one) => !one.containerId && (region === undefined || overlaps(boxOf(one), region)))
    .map((one) => {
      const box = boxOf(one);
      const text = one.type === "text" ? (one.originalText ?? one.text) : one.type === "frame" ? (one.name ?? undefined) : labels.get(one.id);
      return {
        id: one.id,
        kind: one.customData?.note ? "note" : one.type === "freedraw" ? "drawing" : isTriangle(one) ? "triangle" : one.type,
        x: Math.round(box.x),
        y: Math.round(box.y),
        w: Math.round(box.width),
        h: Math.round(box.height),
        ...(text ? { text } : {}),
        ...(one.type === "frame" || one.type === "image" ? {} : { color: nameOf(one) }),
        ...(one.startBinding ? { from: one.startBinding.elementId } : {}),
        ...(one.endBinding ? { to: one.endBinding.elementId } : {}),
        ...(one.frameId ? { frame: one.frameId } : {}),
        ...(one.customData?.sessions?.length ? { sessions: [...one.customData.sessions] } : {}),
        ...(one.customData?.task ? { task: one.customData.task } : {}),
      };
    });
}

const overlaps = (a: Box, b: Box) => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

/** The part of the board that `elements` cover, with a margin. */
export function extent(elements: readonly Element[]): Box {
  const boxes = elements.filter(({ isDeleted }) => !isDeleted).map(boxOf);
  if (boxes.length === 0) return { x: 0, y: 0, width: 1000, height: 700 };
  const { x, y, width, height } = around(boxes);
  return { x: x - 40, y: y - 40, width: width + 80, height: height + 80 };
}
