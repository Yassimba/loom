import { ansiLines, drawMessage } from "./shared.ts";

function codeSpan(line: string): string {
  const content = line || " ";
  const longestRun = Math.max(0, ...Array.from(content.matchAll(/`+/g), (match) => match[0].length));
  const fence = "`".repeat(longestRun + 1);
  const padding = content.startsWith("`") || content.endsWith("`") ? " " : "";
  return `${fence}${padding}${content}${padding}${fence}`;
}

export function transformMermaid(markdown: string, availableWidth: number, arriving: boolean): string {
  return drawMessage(markdown, availableWidth, { arriving })
    .map(({ raw, indent, drawing }) => {
      if (drawing === null) return raw;
      if (drawing === "pending") return "_Drawing Mermaid…_\n";
      const lines = ansiLines(drawing).map((line) => indent + codeSpan(line));
      return lines.join("  \n") + (indent === "" || raw.endsWith("\n") ? "\n" : "");
    })
    .join("");
}
