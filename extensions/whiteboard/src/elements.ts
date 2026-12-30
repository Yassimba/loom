// What is on a board: Excalidraw's elements as this plugin reads and marks them. Pages load this file, so what only the
// agent needs is in drawing.ts.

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

/** `elements` as Excalidraw stacks them, the lowest first. */
export const inOrder = (elements: readonly Element[]) => elements.toSorted((a, b) => ((a.index ?? "") < (b.index ?? "") ? -1 : 1));

const random = () => Math.floor(Math.random() * 2 ** 31);

/** `element` with `patch`, as an edit that wins from the one it was made on. */
export const edited = (element: Element, patch: Partial<Element>): Element => ({
  ...element,
  ...patch,
  version: element.version + 1,
  versionNonce: random(),
  updated: Date.now(),
});

/** A new element. Excalidraw gives it an `index`, above the others. */
export const newElement = (type: string, box: Box, more: Partial<Element> = {}): Element => ({
  id: crypto.randomUUID(),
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

/** A sticky note, still without words. */
export const newNote = (box: Box, color: Color = "yellow", customData: Element["customData"] = {}): Element =>
  newElement("rectangle", box, { strokeColor: "transparent", backgroundColor: COLORS[color].fill, customData: { ...customData, note: true } });

/** What changes in who works on an item, and in what a new session would do there. */
export type Work = {
  /** Those it does not name stay. */
  readonly sessions?: { readonly add?: readonly string[]; readonly remove?: readonly string[] };
  /** "" takes it away. */
  readonly task?: string;
};

/** `element` with other sessions at work on it, or another task. */
export function assigned(element: Element, { sessions, task }: Work): Element {
  const { sessions: before = [], task: planned, ...rest } = element.customData ?? {};
  const { add = [], remove = [] } = sessions ?? {};
  const now = [...new Set([...before, ...add])].filter((one) => !remove.includes(one));
  const next = task ?? planned;
  return edited(element, { customData: { ...rest, ...(now.length > 0 ? { sessions: now } : {}), ...(next ? { task: next } : {}) } });
}

/** Whether sessions can work on `element`: anything with a box of its own. */
export const isHost = ({ type, containerId, isDeleted }: Element) => !isDeleted && !containerId && !["arrow", "line", "freedraw"].includes(type);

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

/** Whether two boxes share room; touching is not sharing. */
export const covers = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export function around(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y };
}

export const centre = ({ x, y, width, height }: Box): Point => ({ x: x + width / 2, y: y + height / 2 });

export const within = ({ x, y }: Point, box: Box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

/** The box an element covers: a line's `x` and `y` are its start, not its corner. */
export function boxOf(element: Element): Box {
  if (!element.points) return { x: element.x, y: element.y, width: element.width, height: element.height };
  const xs = element.points.map(([x]) => element.x + x);
  const ys = element.points.map(([, y]) => element.y + y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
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
    .filter((one) => !one.containerId && (region === undefined || covers(boxOf(one), region)))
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

/** The part of the board that `elements` cover, with a margin. */
export function extent(elements: readonly Element[]): Box {
  const boxes = elements.filter(({ isDeleted }) => !isDeleted).map(boxOf);
  if (boxes.length === 0) return { x: 0, y: 0, width: 1000, height: 700 };
  const { x, y, width, height } = around(boxes);
  return { x: x - 40, y: y - 40, width: width + 80, height: height + 80 };
}
