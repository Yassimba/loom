export type Tone = "neutral" | "warning" | "reached";

/** How much of each is in use, in percent. */
export type Shares = { readonly cpu: number; readonly memory: number; readonly disk: number };

/** How full it is, in percent. */
export function share({ used, total }: { readonly used: number; readonly total: number }): number {
  return total > 0 ? Math.max(0, Math.min(100, (used / total) * 100)) : 0;
}

export function toneOf(percent: number): Tone {
  if (percent >= 95) return "reached";
  return percent >= 85 ? "warning" : "neutral";
}
