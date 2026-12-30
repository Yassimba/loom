import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { changed, drawn, erased, type Item, placed } from "../src/drawing.ts";
import { assigned, type Element, hostAt, shown, worked } from "../src/elements.ts";

const flow = () =>
  drawn(
    [
      { kind: "note", id: "idea", x: 0, y: 0, text: "Idea" },
      { kind: "rectangle", id: "build", x: 400, y: 0, w: 200, h: 200, text: "Build", color: "blue" },
      { kind: "arrow", id: "then", from: "idea", to: "build", text: "then" },
    ],
    [],
  ).elements;
const byId = (elements: readonly Element[], id: string) => elements.find((one) => one.id === id)!;
/** `elements` with `next` in place of the ones it names, as a board after a write. */
const after = (elements: readonly Element[], next: readonly Element[]) => [...elements.filter(({ id }) => !next.some((one) => one.id === id)), ...next];

describe("drawing", () => {
  it("attaches an arrow to both of its ends, between their edges", () => {
    const board = flow();
    const arrow = byId(board, "then");
    assert.equal(arrow.startBinding?.elementId, "idea");
    assert.equal(arrow.endBinding?.elementId, "build");
    assert.ok(arrow.x > 200 && arrow.x < 210);
    assert.ok(arrow.x + arrow.width > 390 && arrow.x + arrow.width < 400);
    for (const id of ["idea", "build"]) assert.ok(byId(board, id).boundElements?.some((one) => one.id === "then"));
  });

  it("puts what lies in a new frame into it, also what was there", () => {
    const board = flow();
    const { elements } = drawn([{ kind: "frame", id: "plan", x: -20, y: -20, w: 300, h: 300, text: "Plan" }], board);
    assert.equal(byId(elements, "idea").frameId, "plan");
    assert.equal(
      elements.find(({ id }) => id === "build"),
      undefined,
    );
  });

  it("orders new elements above the old ones", () => {
    const board = flow();
    const { elements } = drawn([{ kind: "text", id: "last", x: 0, y: 0, text: "last" }], board);
    for (const one of board) assert.ok(elements[0]!.index! > one.index!);
  });

  it("shrinks a note's words to fit, and grows any other shape", () => {
    const text = "word ".repeat(60).trim();
    const { elements } = drawn(
      [
        { kind: "note", id: "note", x: 0, y: 0, text },
        { kind: "rectangle", id: "box", x: 0, y: 0, w: 200, h: 100, text },
      ],
      [],
    );
    assert.ok(elements.find((one) => one.containerId === "note")!.fontSize! < 28);
    assert.ok(byId(elements, "box").height > 100);
  });

  it("refuses an arrow to nothing and a taken id", () => {
    assert.throws(() => drawn([{ kind: "arrow", from: "idea", to: "gone" }], flow()), /no item "gone"/);
    assert.throws(() => drawn([{ kind: "note", id: "idea", x: 0, y: 0, text: "" }], flow()), /id_taken/);
  });
});

describe("lines and triangles", () => {
  const roof = () => drawn([{ kind: "triangle", id: "roof", x: 100, y: 50, w: 200, h: 80, color: "red" }], []).elements;

  it("draws a filled triangle in its box, and reads it back as one", () => {
    const [one] = shown(roof());
    assert.deepEqual([one!.kind, one!.x, one!.y, one!.w, one!.h, one!.color], ["triangle", 100, 50, 200, 80, "red"]);
    assert.notEqual(roof()[0]!.backgroundColor, "transparent");
  });

  it("moves and resizes it by its box", () => {
    const [one] = shown(changed([{ id: "roof", x: 0, w: 400, color: "blue" }], roof()));
    assert.deepEqual([one!.x, one!.y, one!.w, one!.h, one!.color], [0, 50, 400, 80, "blue"]);
  });

  it("fills only a line that closes", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    const [open, closed] = drawn(
      [
        { kind: "line", points, color: "green" },
        { kind: "line", points, color: "green", closed: true },
      ],
      [],
    ).elements;
    assert.deepEqual([open!.backgroundColor === "transparent", closed!.backgroundColor === "transparent"], [true, false]);
  });

  it("says that it holds no text and takes no arrow", () => {
    assert.throws(() => changed([{ id: "roof", text: "Roof" }], roof()), /holds no text/);
    assert.throws(() => drawn([{ kind: "arrow", from: "roof", to: { x: 0, y: 0 } }], roof()), /no_arrow_to_line/);
  });
});

describe("placing", () => {
  const house: Item[] = [
    { kind: "rectangle", id: "wall", x: 0, y: 0, w: 300, h: 200 },
    {
      kind: "line",
      id: "ground",
      points: [
        { x: -50, y: 200 },
        { x: 350, y: 200 },
      ],
    },
    { kind: "text", id: "word", x: 100, y: 50, text: "Home" },
  ];
  const touching = (a: readonly Element[], b: readonly Element[]) =>
    shown(a).some((one) => shown(b).some((two) => one.x < two.x + two.w && two.x < one.x + one.w && one.y < two.y + two.h && two.y < one.y + one.h));

  it("moves a drawing that would cover something, as a whole", () => {
    const board = flow();
    const { items, moved } = placed(house, board, undefined);
    assert.equal(moved, true);
    const { elements } = drawn(items, board);
    assert.equal(touching(elements, board), false);
    const [wall, , word] = shown(elements);
    assert.deepEqual([word!.x - wall!.x, word!.y - wall!.y], [100, 50]);
  });

  it("puts it near what a person looks at", () => {
    const screen = { x: 5000, y: 5000, width: 1000, height: 800 };
    const [wall] = shown(drawn(placed(house, flow(), screen).items, flow()).elements);
    assert.ok(wall!.x > 5000 && wall!.x < 6000 && wall!.y > 5000 && wall!.y < 5800);
  });

  it("leaves one alone that covers nothing, also in a frame or around things", () => {
    const board = flow();
    const framed = after(board, drawn([{ kind: "frame", id: "plan", x: -20, y: -20, w: 700, h: 900, text: "Plan" }], board).elements);
    const inside: Item[] = [
      { kind: "note", x: 0, y: 260, text: "Below" },
      { kind: "arrow", from: "idea", to: { x: 100, y: 260 } },
    ];
    assert.equal(placed(inside, framed, undefined).moved, false);
    assert.equal(placed([{ kind: "frame", x: -20, y: -20, w: 700, h: 300, text: "Around" }], board, undefined).moved, false);
  });
});

describe("sessions on an item", () => {
  const plan = () =>
    drawn(
      [
        { kind: "frame", id: "shop", x: -50, y: -50, w: 900, h: 500, text: "Shop" },
        { kind: "rectangle", id: "pay", x: 0, y: 0, w: 200, h: 100, text: "Payment", sessions: ["s1"] },
        { kind: "rectangle", id: "card", x: 400, y: 0, w: 280, h: 60, sessions: ["s2"] },
        { kind: "arrow", id: "line", from: "pay", to: "card" },
      ],
      [],
    ).elements;

  it("stay on it when it moves, and with a note that stays a note", () => {
    const moved = after(plan(), changed([{ id: "pay", x: 100, color: "green" }], plan()));
    assert.deepEqual(shown(moved).find(({ id }) => id === "pay")!.sessions, ["s1"]);
    const note = drawn([{ kind: "note", id: "n", x: 0, y: 0, text: "Idea" }], []).elements;
    const [one] = shown(after(note, changed([{ id: "n", sessions: { add: ["s3"] } }], note)));
    assert.deepEqual([one!.kind, one!.sessions], ["note", ["s3"]]);
  });

  it("are drawn on the outline of the item, which says whose it is when it has no words", () => {
    const board = [...plan(), ...drawn([{ kind: "ellipse", id: "round", x: 0, y: 900, w: 100, h: 100, sessions: ["s3"] }], plan()).elements];
    assert.deepEqual(
      worked(board).map(({ id, corner, bare }) => [id, Math.round(corner * 100), bare]),
      [
        ["pay", 0, false],
        ["card", 0, true],
        ["round", 15, false],
      ],
    );
    assert.deepEqual(worked(erased(["pay", "card"], plan())), []);
  });

  it("stay when another one comes or goes", () => {
    const on = (sessions: { add?: string[]; remove?: string[] }) =>
      shown(after(plan(), changed([{ id: "pay", sessions }], plan()))).find(({ id }) => id === "pay")!.sessions;
    assert.deepEqual(on({ add: ["s2", "s1"] }), ["s1", "s2"]);
    assert.deepEqual(on({ add: ["s2"], remove: ["s1"] }), ["s2"]);
    assert.deepEqual(on({ remove: ["s9"] }), ["s1"]);
    assert.equal(on({ remove: ["s1"] }), undefined);
  });

  it("leave the size of their item, and its words, as they are", () => {
    const [only, ...rest] = changed([{ id: "pay", sessions: { add: ["s2", "s3"] } }], plan());
    assert.deepEqual([only!.id, only!.height], ["pay", 100]);
    assert.ok(rest.every(({ type }) => type === "arrow"));
  });

  it("go on the topmost item, on a frame only beside the items in it, never on a line", () => {
    assert.equal(hostAt(plan(), { x: 100, y: 50 })?.id, "pay", "not on its words");
    assert.equal(hostAt(plan(), { x: 300, y: 50 })?.id, "shop");
    assert.equal(hostAt(plan(), { x: 5000, y: 0 }), undefined);
    assert.throws(() => changed([{ id: "line", sessions: { add: ["s1"] } }], plan()), /no_sessions_on_line/);
  });
});

describe("changing", () => {
  it("takes a shape's label and arrows along", () => {
    const board = flow();
    const next = changed([{ id: "build", y: 600 }], board);
    const label = next.find((one) => one.containerId === "build")!;
    assert.ok(label.y > 600 && label.y < 800);
    assert.ok(byId(next, "then").height > 300);
    for (const one of next) assert.equal(one.version, 2);
    assert.equal(
      next.find(({ id }) => id === "idea"),
      undefined,
    );
  });

  it("moves a frame with everything in it", () => {
    const board = flow();
    const framed = after(board, drawn([{ kind: "frame", id: "plan", x: -20, y: -20, w: 700, h: 300, text: "Plan" }], board).elements);
    const next = after(framed, changed([{ id: "plan", x: 80 }], framed));
    assert.equal(byId(next, "idea").x, 100);
    assert.equal(byId(next, "build").x, 500);
    assert.equal(byId(next, "then").width, byId(framed, "then").width);
  });

  it("takes the arrows of a shape along that grows with its words", () => {
    const next = changed([{ id: "build", x: 0, y: 600, text: "word ".repeat(60).trim() }], flow());
    const build = byId(next, "build");
    const then = byId(next, "then");
    assert.ok(build.height > 200);
    assert.ok(Math.abs(then.y + then.points!.at(-1)![1] - (build.y - 6)) < 2, "it ends just above the shape");
  });

  it("draws nothing broken between two items in one place, or from an item to itself", () => {
    const same = { kind: "rectangle", x: 0, y: 0, w: 100, h: 100 } as const;
    const items: Item[] = [
      { ...same, id: "a" },
      { ...same, id: "b" },
      { kind: "arrow", from: "a", to: "b" },
      { kind: "arrow", from: "a", to: "a", text: "again" },
    ];
    const numbers = JSON.stringify(drawn(items, []).elements, (_key, value) => (typeof value === "number" && !Number.isFinite(value) ? "broken" : value));
    assert.doesNotMatch(numbers, /broken/);
  });

  it("gives words to a shape that had none", () => {
    const { elements } = drawn([{ kind: "ellipse", id: "bare", x: 0, y: 0, w: 200, h: 100 }], []);
    assert.equal(shown(after(elements, changed([{ id: "bare", text: "Now named" }], elements)))[0]!.text, "Now named");
  });
});

it("erases a shape with its words and lets its arrows go", () => {
  const board = flow();
  const next = after(board, erased(["idea"], board));
  assert.deepEqual(
    shown(next)
      .map(({ id }) => id)
      .sort(),
    ["build", "then"],
  );
  assert.equal(byId(next, "then").startBinding, null);
});

it("leaves the session's name out of a box with other items on it", () => {
  const box = { kind: "rectangle", id: "net", x: 0, y: 0, w: 600, h: 300, sessions: ["one"] } as const;
  const bare = (...others: Item[]) => worked(drawn([box, ...others], []).elements)[0]!.bare;
  assert.equal(bare(), true);
  assert.equal(bare({ kind: "text", x: 10, y: 10, text: "Heading" }), false);
  assert.equal(bare({ kind: "rectangle", x: -10, y: -10, w: 700, h: 400, color: "yellow" }), false);
  assert.equal(bare({ kind: "rectangle", x: 700, y: 0, w: 100, h: 100 }), true);
  assert.equal(bare({ kind: "arrow", from: { x: 100, y: 100 }, to: { x: 900, y: 100 } }), true);
  const under = drawn([{ kind: "rectangle", id: "around", x: -50, y: -50, w: 900, h: 500 }, box], []).elements;
  assert.equal(worked(under)[0]!.bare, true);
  const board = drawn([box, { kind: "text", id: "heading", x: 10, y: 10, text: "Heading" }], []).elements;
  assert.equal(worked(after(board, erased(["heading"], board)))[0]!.bare, true);
});

it("tells the agent a shape and its words as one item", () => {
  assert.deepEqual(
    shown(flow()).map(({ id, kind, text, color, from, to }) => ({ id, kind, text, color, from, to })),
    [
      { id: "idea", kind: "note", text: "Idea", color: "yellow", from: undefined, to: undefined },
      { id: "build", kind: "rectangle", text: "Build", color: "blue", from: undefined, to: undefined },
      { id: "then", kind: "arrow", text: "then", color: "black", from: "idea", to: "build" },
    ],
  );
});
