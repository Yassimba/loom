/** The most of the strip that marks take. The rest is left to show how far apart they are. */
const FULL = 0.6;

/** How much smaller marks with these `sizes` have to be on a strip of this `length`. */
export function squeezeOf(sizes: readonly number[], length: number): number {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  return Math.min(1, (FULL * length) / (total || 1));
}

/** The middles of marks as near as possible to where they belong (`wanted`, rising), without overlap and within `length`. */
export function spread(wanted: readonly number[], sizes: readonly number[], length: number): readonly number[] {
  // How far each mark is below the first when all touch. Without it, "no overlap" is only "never above the one before".
  let below = 0;
  const offsets = sizes.map((size, at) => {
    if (at > 0) below += ((sizes[at - 1] ?? 0) + size) / 2;
    return below;
  });
  // Marks that would overlap form a group, which lies around the average of where they belong.
  const groups: { sum: number; count: number }[] = [];
  wanted.forEach((place, at) => {
    let group = { sum: place - (offsets[at] ?? 0), count: 1 };
    for (let above = groups.at(-1); above && above.sum / above.count > group.sum / group.count; above = groups.at(-1)) {
      groups.pop();
      group = { sum: above.sum + group.sum, count: above.count + group.count };
    }
    groups.push(group);
  });
  const first = (sizes[0] ?? 0) / 2;
  const last = length - below - (sizes.at(-1) ?? 0) / 2;
  return groups
    .flatMap(({ sum, count }) => Array<number>(count).fill(Math.max(first, Math.min(last, sum / count))))
    .map((place, at) => place + (offsets[at] ?? 0));
}

/** Reads `value` on the scale `from` and gives its place on the scale `to`. Both rise, and their points belong together. */
export function convert(value: number, from: readonly number[], to: readonly number[]): number {
  const next = from.findIndex((point, at) => at > 0 && value <= point);
  const at = next < 0 ? from.length - 1 : next;
  const [a = 0, b = 0, c = 0, d = 0] = [from[at - 1], from[at], to[at - 1], to[at]];
  const part = b === a ? 0 : Math.min(1, Math.max(0, (value - a) / (b - a)));
  return c + part * (d - c);
}
