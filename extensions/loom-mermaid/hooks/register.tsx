import type { Elements, Register, RenderSurface, TextProps } from "claude-code";
import { atom, read, update } from "claude-code";
import { resolveClassStyle } from "../src/loom-mermaid/class-style.ts";
import type { Role } from "../src/loom-mermaid/types.ts";
import { ansiLines, type Drawn, drawMessage, fenced, GUIDANCE } from "../src/shared.ts";

const DEFAULT_COLUMNS = 100;
const BULLET_COLUMNS = 2;

const THEME: Partial<Record<Role, TextProps>> = {
  border: { dimColor: true },
  edge: { color: "cyan" },
  edgeLabel: { color: "cyan", dimColor: true },
  title: { bold: true },
};

type Span = Drawn["art"]["styled"][number][number];

function spanStyle(span: Span, art: Drawn["art"]): TextProps {
  const cls = resolveClassStyle(span.classes, art.classDefs);
  const bold = cls?.bold === true;
  const stroke = span.role === "border" ? cls?.stroke : undefined;
  if (stroke !== undefined) return { color: stroke, bold };
  return { ...THEME[span.role], ...(bold ? { bold } : {}) };
}

function runs({ art }: Drawn) {
  return art.styled.map((row) => row.map((span) => ({ text: span.text, href: span.href, style: spanStyle(span, art) })));
}

const PENDING = "Drawing Mermaid…";

function diagram({ Box, Link, Text }: Pick<Elements[RenderSurface], "Box" | "Link" | "Text">, drawn: Drawn, indent: string, key: string) {
  return (
    <Box key={key} flexDirection="column">
      {runs(drawn).map((row, y) => (
        <Text key={`row-${y}`} wrap="truncate">
          {indent}
          {row.map((run, x) => (
            <Text key={`run-${x}`} {...run.style}>
              {run.href === undefined || run.text.trim() === "" ? run.text : <Link href={run.href}>{run.text}</Link>}
            </Text>
          ))}
        </Text>
      ))}
    </Box>
  );
}

function transcriptText(text: string, columns: number): string {
  return drawMessage(text, columns, { arriving: false })
    .map(({ raw, indent, drawing, fence }) => {
      if (fence === "open") return "";
      if (drawing === null || drawing === "pending") return raw;
      return fenced(ansiLines(drawing).join("\n")).replace(/^(?=.)/gm, indent);
    })
    .join("");
}

function appendedTranscriptText(before: string, text: string, columns: number): string {
  return transcriptText(text, columns).slice(transcriptText(before, columns).length);
}

const MAX_ARRIVING_REPLIES = 32;

function rememberArriving(arriving: Map<string, string>, id: string, text: string): void {
  arriving.delete(id);
  arriving.set(id, text);
  if (arriving.size > MAX_ARRIVING_REPLIES) arriving.delete(arriving.keys().next().value as string);
}

const drawsCharacterArt = (surfaces: readonly string[]) => surfaces.every((surface) => surface === "terminal");

const arrivingFence = atom({ plugin: "loom-mermaid", key: "arriving" } as const, null);

export const register: Register = (on) => {
  let lastDrawnColumns = DEFAULT_COLUMNS;
  const arriving = new Map<string, string>();

  on("classic.MessageDisplay", async ($, e, next) => {
    const result = await next(e);
    if (!drawsCharacterArt(await $.session.surfaces())) return result;
    const before = arriving.get(e.message_id) ?? "";
    const text = before + e.delta;
    if (e.final) arriving.delete(e.message_id);
    else rememberArriving(arriving, e.message_id, text);

    const last = drawMessage(text, lastDrawnColumns, { arriving: true }).at(-1);
    const open = !e.final && last?.fence === "open" ? last.raw : null;
    if ((await read($, arrivingFence)) !== open) await update($, arrivingFence, () => open);

    const displayContent = appendedTranscriptText(before, text, lastDrawnColumns - BULLET_COLUMNS);
    return displayContent === e.delta ? result : { ...result, displayContent };
  });

  on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
    if (e.surface !== "terminal") return next(e);
    lastDrawnColumns = e.viewport?.columns ?? lastDrawnColumns;
    const fence = await read($, arrivingFence);
    if (fence === null || e.props.hasSurvey) return next(e);
    const drawing = drawMessage(fence, e.props.bodyColumns, { arriving: true })[0]?.drawing ?? null;
    if (drawing === null) return next(e);
    const ui = $.ui.resolve(e);
    return drawing === "pending" ? <ui.Text italic>{PENDING}</ui.Text> : diagram(ui, drawing, "", "preview");
  });

  on("prompt.compose", async (_$, e, next) => {
    const { sections } = await next(e);
    return {
      sections: [...sections, { id: "loom-mermaid:guidance", text: GUIDANCE, scope: "session" }],
    };
  });

  on("ui.render", { component: "AssistantMessage" }, ($, e, next) => {
    if (e.surface !== "terminal") return next(e);
    lastDrawnColumns = e.viewport?.columns ?? DEFAULT_COLUMNS;
    const parts = drawMessage(e.props.text, lastDrawnColumns - BULLET_COLUMNS, { arriving: true });
    if (parts.every((part) => part.drawing === null)) return next(e);

    const ui = $.ui.resolve(e);
    const { Box, Markdown, Text } = ui;
    const body = (
      <Box flexDirection="column" gap={1}>
        {parts.map(({ raw, indent, drawing }, at) => {
          if (drawing === null) {
            return raw.trim() === "" ? null : <Markdown key={`text-${at}`} text={raw.trimEnd()} />;
          }
          if (drawing === "pending") {
            return (
              <Text key={`pending-${at}`} italic>
                {PENDING}
              </Text>
            );
          }
          return diagram(ui, drawing, indent, `diagram-${at}`);
        })}
      </Box>
    );
    const bullet = e.props.isFirstOfReply ? "⏺ " : "  ";
    return (
      <Box flexDirection="row" marginTop={1}>
        <Text>{bullet}</Text>
        {body}
      </Box>
    );
  });
};
