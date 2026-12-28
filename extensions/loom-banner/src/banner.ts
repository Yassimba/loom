import { LOGO, PURPLE } from "./logo.ts";

const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(PURPLE.slice(at, at + 2), 16));

/**
 * The banner's lines for a terminal `width` columns wide: the logo with `labels` beside its first rows, or `title`
 * alone where the logo would not fit. The host styles the words and says how it cuts a line.
 */
export function banner(width: number, title: string, labels: string[], truncate: (line: string, width: number) => string): string[] {
  if (width < 48) return [truncate(title, width)];
  return LOGO.map((line, row) => truncate(`\x1b[38;2;${red};${green};${blue}m${line}\x1b[39m${labels[row] ?? ""}`, width));
}
