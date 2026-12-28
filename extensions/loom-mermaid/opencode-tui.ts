import { bold, type CliRenderer, fg, link, type RGBA, StyledText, type TextChunk, TextRenderable } from "@opentui/core";
import { resolveClassStyle } from "./src/loom-mermaid/class-style.ts";
import type { Role } from "./src/loom-mermaid/types.ts";
import { type Drawn, drawMessage } from "./src/shared.ts";

type Theme = { text: { base: RGBA; muted: RGBA; feedback: { info: { base: RGBA } } } };
type RenderFence = (token: { raw: string; text: string }) => TextRenderable | undefined;
export type TuiContext = {
  renderer: CliRenderer;
  theme: Theme;
  markdown: { registerCodeBlockRenderer(language: string, render: RenderFence): () => void };
};

function roleColor(role: Role, { text }: Theme): RGBA {
  if (role === "border") return text.muted;
  if (role === "edge" || role === "edgeLabel") return text.feedback.info.base;
  return text.base;
}

function styledText({ art }: Drawn, theme: Theme): StyledText {
  const chunks = art.styled.flatMap((row, y) => {
    const spans = row.map((span): TextChunk => {
      const style = resolveClassStyle(span.classes, art.classDefs);
      const stroke = span.role === "border" ? style?.stroke : undefined;
      let chunk = fg(stroke ?? roleColor(span.role, theme))(span.text);
      if (style?.bold || span.role === "title") chunk = bold(chunk);
      return span.href === undefined ? chunk : link(span.href)(chunk);
    });
    return y === 0 ? spans : [fg(theme.text.base)("\n"), ...spans];
  });
  return new StyledText(chunks);
}

function draw(fence: string, columns: number): Drawn | null {
  const drawing = drawMessage(fence, columns, { arriving: true })[0]?.drawing ?? null;
  return drawing === "pending" ? null : drawing;
}

export default {
  id: "loom-mermaid",
  setup(context: TuiContext) {
    // A fence learns its width only after layout, so a new one starts at the width of the last.
    let lastColumns = context.renderer.width;

    context.markdown.registerCodeBlockRenderer("mermaid", ({ raw, text }) => {
      if (draw(raw, Number.POSITIVE_INFINITY) === null) return undefined;
      let columns = lastColumns;
      const content = () => {
        const drawing = draw(raw, columns);
        return drawing === null ? text : styledText(drawing, context.theme);
      };
      return new TextRenderable(context.renderer, {
        content: content(),
        width: "100%",
        wrapMode: "none",
        onSizeChange() {
          if (this.width === columns) return;
          columns = this.width;
          lastColumns = columns;
          this.content = content();
        },
      });
    });
  },
};
