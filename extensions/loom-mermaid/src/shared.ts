import { type Fence, scanFences } from "./fences.ts";
import { render, toAnsi } from "./loom-mermaid/index.ts";
import type { MermaidArt } from "./loom-mermaid/types.ts";
import { drawArriving } from "./streaming.ts";

export const GUIDANCE = `Use a fenced \`mermaid\` block, which renders in the user's session, wherever a diagram is easier to read than prose, and several to show several aspects. Choose by subject: architecture for deployed services, flowchart for dependencies and decisions, sequence for interactions, state for lifecycles, ER or class for models, mindmap for hierarchies, timeline or git graph for history, pie for proportions. Keep labels short. Mark a change after the node, outside its brackets, as in A[Added]:::green: :::red is removed, :::green added, :::orange changed. Their colors come by themselves, so write no classDef. Without changes, group things with colored outlines.`;

const diffStrokes = { red: "#9f5555", orange: "#9a7438", green: "#4f8560" };

function withDiffClasses(source: string): { source: string; dimStrokes: string[] } {
  const defaults = Object.entries(diffStrokes).filter(([name]) => {
    const used = new RegExp(`:::\\s*${name}\\b|\\bclass\\s+[^\\n]+\\s+${name}\\b`).test(source);
    return used && !new RegExp(`\\bclassDef\\s+${name}\\b`).test(source);
  });
  return {
    source: [source, ...defaults.map(([name, stroke]) => `classDef ${name} stroke:${stroke}`)].join("\n"),
    dimStrokes: defaults.map(([, stroke]) => stroke),
  };
}

export type Drawn = { art: MermaidArt; dimStrokes: string[] };

const drawingCache = new Map<string, Drawn | null>();
const CACHE_SIZE = 64;

function drawDiagram(source: string, columns: number): Drawn | null {
  const key = `${columns}\0${source.trimEnd()}`;
  const hit = drawingCache.get(key);
  if (hit !== undefined) {
    drawingCache.delete(key);
    drawingCache.set(key, hit);
    return hit;
  }
  const styled = withDiffClasses(source);
  const art = render(styled.source, { maxWidth: columns });
  const out = !art || art.width > columns ? null : { art, dimStrokes: styled.dimStrokes };
  drawingCache.set(key, out);
  if (drawingCache.size > CACHE_SIZE) drawingCache.delete(drawingCache.keys().next().value as string);
  return out;
}

export type Part = {
  raw: string;
  indent: string;
  drawing: Drawn | "pending" | null;
  fence: "open" | "closed" | null;
};

function draw(fence: Fence, columns: number, arriving: boolean): Part["drawing"] {
  if (fence.closed) return drawDiagram(fence.source, columns);
  const waitsForItsCloser = fence.nested;
  if (waitsForItsCloser) return null;
  if (!arriving) return drawDiagram(fence.source, columns);
  return drawArriving(fence.source, (source) => drawDiagram(source, columns));
}

export function drawMessage(markdown: string, columns: number, { arriving }: { arriving: boolean }): Part[] {
  return scanFences(markdown).map(({ raw, mermaid }) => ({
    raw,
    indent: mermaid?.indent ?? "",
    drawing: mermaid ? draw(mermaid, columns - mermaid.indent.length, arriving) : null,
    fence: mermaid ? (mermaid.closed ? "closed" : "open") : null,
  }));
}

export function fenced(text: string): string {
  const longestRun = Math.max(0, ...Array.from(text.matchAll(/`+/g), (match) => match[0].length));
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  return `${fence}\n${text}\n${fence}\n`;
}

export function ansiLines({ art, dimStrokes }: Drawn): string[] {
  const sgrValues = dimStrokes.map((hex) => `38;2;${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(";")}`);
  return toAnsi(art).map((line) => sgrValues.reduce((result, sgr) => result.replaceAll(`\u001b[${sgr}m`, `\u001b[2;${sgr}m`), line));
}
