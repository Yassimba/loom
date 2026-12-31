export type Color = { readonly r: number; readonly g: number; readonly b: number };

/** The hue that Threads gives a project's name (`project-badge.ts` there), in degrees. */
export function hue(name: string): number {
  let hash = 0;
  for (const letter of name) hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) >>> 0;
  return hash % 360;
}

/** The color of the letters in a project's badge in Threads (`session-row.module.css` there). */
export const badgeColor = (name: string, dark: boolean) => `oklch(${dark ? "76% 0.14" : "48% 0.15"} ${hue(name)})`;

const colors = new Map<string, Color>();

/** The badge's color in numbers, as the orb's engine takes it. */
export function colorOf(name: string, dark: boolean): Color {
  const css = badgeColor(name, dark);
  const known = colors.get(css);
  if (known !== undefined) return known;
  const pen = new OffscreenCanvas(1, 1).getContext("2d");
  if (pen === null) return { r: 0, g: 0, b: 0 };
  pen.fillStyle = css;
  pen.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = pen.getImageData(0, 0, 1, 1).data;
  const color = { r, g, b };
  colors.set(css, color);
  return color;
}
