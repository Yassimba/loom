import assert from "node:assert/strict";
import { test } from "node:test";
import { render } from "../src/loom-mermaid/index.ts";
import { parseHref } from "../src/loom-mermaid/statements.ts";

test("two sources into the same two end boxes: the second source moves to the far side, so no edges cross", () => {
  const art = render(`flowchart LR
  B[Builder]
  A[API]
  subgraph CH[Server]
    M["MergeTree<br/>grid versions<br/>replicated"]
    R["RocksDB<br/>tiles<br/>local"]
  end
  B -->|reads| M
  B -->|writes| R
  A -->|key lookups| R
  A -->|scans, history| M`);
  assert.ok(art);
  const text = art.plain.join("\n");
  assert.ok(!/[┼╫]/.test(text));
  const api = art.plain.find((row) => row.includes("│ API │")) ?? "";
  assert.ok(api.indexOf("API") > Math.max(...art.plain.map((row) => row.indexOf("MergeTree"))));
  assert.equal(text.split("◄").length - 1, 2);
  for (const label of ["reads", "writes", "key lookups", "scans, history"]) assert.ok(text.includes(label), label);
});

test("unlabelled edges between two sources and two targets keep their one shared trunk", () => {
  const art = render("flowchart LR\n  A --> X\n  A --> Y\n  B --> X\n  B --> Y");
  assert.ok(art);
  assert.ok(!art.plain.join("\n").includes("◄"));
});

test("a sequence message label keeps a blank cell from both lifelines", () => {
  const art = render("sequenceDiagram\n  A->>B: a fairly long message\n  A->>C: go");
  assert.ok(art);
  assert.ok(art.plain.some((row) => row.includes("│ a fairly long message │")));
  assert.ok(art.plain.some((row) => /│ +go +│ +│/.test(row)));
});

test("text is not cut when the diagram has room", () => {
  const label = "binding engine keeps both in sync";
  const art = render(`flowchart LR\n  A -->|${label}| B`, { maxWidth: 120 });
  assert.ok(art?.plain.join("\n").includes(label));
});

test("an empty circle is a start or end marker", () => {
  const art = render("flowchart TD\n  s(( )) --> a[step]\n  a --> e((( )))");
  assert.ok(art);
  assert.deepEqual(art.warnings, []);
  assert.match(art.plain.join("\n"), /●[\s\S]*step[\s\S]*◉/);
});

test("a chain that fans into a frame sits level with the fan", () => {
  const art = render(`flowchart LR
  C[Client] --> F[Facade]
  F --> P
  F --> K
  subgraph Mono
    P
    K
    O
    I
    U
  end`);
  assert.ok(art);
  const row = (name: string): number => art.plain.findIndex((line) => line.includes(name));
  assert.ok(row("Facade") > row("│ P │") && row("Facade") < row("│ K │"));
});

test("a source takes the far side of end boxes only when that draws fewer crossings", () => {
  const art = render(`flowchart LR
  User --> Web
  Web -->|reads| DB
  Web -->|caches| Cache
  Worker -->|writes| DB
  Worker -->|invalidates| Cache`);
  assert.ok(art);
  const row = art.plain.find((line) => line.includes("Worker")) ?? "";
  assert.ok(row.indexOf("Worker") > row.indexOf("DB"));
  const plain = render("flowchart LR\n  A -->|x| P\n  A -->|y| Q");
  assert.ok(plain && !plain.plain.join("\n").includes("◄"));
});

test("no two labels stack: the later one moves onto a stretch only its edge uses", () => {
  const art = render(`flowchart LR
  A[Application] -->|one transaction| D[Business rows]
  R[Message relay] -->|read unsent| D
  R -->|deliver| X[Outside system]`);
  assert.ok(art);
  assert.ok(art.plain.some((row) => /─ deliver ─+▶│ Outside system/.test(row)));
});

test("C4 shows a technology and a description that are given by name", () => {
  const art = render(
    'C4Context\n  System(a, "Shop", $descr="sells books")\n  Container(b, "API", $techn="Go", $tags="v1")\n  Rel(a, b, "calls", $techn="HTTPS")',
  );
  assert.ok(art);
  const text = art.plain.join("\n");
  for (const words of ["sells books", "[Go]", "[HTTPS]"]) assert.ok(text.includes(words), words);
  assert.ok(!text.includes("v1"));
});

test("only an address becomes a link, not the tooltip of a function", () => {
  assert.deepEqual(parseHref(' A "https://a.nl" "tip"'), ["A", "https://a.nl"]);
  assert.deepEqual(parseHref(' A href "https://a.nl"'), ["A", "https://a.nl"]);
  assert.equal(parseHref(' A openShop "tip"'), null);
  assert.equal(parseHref(' A call openShop() "tip"'), null);
});
