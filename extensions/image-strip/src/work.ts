import type { Step } from "../contract.ts";

/** A line in the chat about an agent's work, by the last step in it. */
export type WorkLine = { readonly step: string };

export type Seen = {
  readonly call: string;
  readonly step: number;
  readonly at: number;
  /** The subagent that looked at it. */
  readonly agent?: string | undefined;
};

export type Chat = { readonly steps: readonly Step[]; readonly messages: readonly number[] };

/**
 * The images that belong under each line, in the order of `images`. `lines` are the ones in the page, from top to
 * bottom. An image whose line is not in the page is left out.
 */
export function imagesByLine<Image extends Seen, Line extends WorkLine>(
  images: readonly Image[],
  lines: readonly Line[],
  { steps, messages }: Chat,
): Map<Line, Image[]> {
  const entries = new Map(steps.map(({ id, entry }) => [id, entry]));
  // The page can know a step before we do. That step is the newest one.
  const ends = lines.map((line) => ({ line, entry: entries.get(line.step) ?? Number.POSITIVE_INFINITY }));
  const lineOf = (image: Image) => {
    // A subagent's image goes with what the agent of this chat did at that time.
    const step = image.agent === undefined ? image.step : Math.max(0, ...steps.filter(({ at }) => at <= image.at).map(({ entry }) => entry));
    const own = ends.find(({ line }) => line.step === image.call);
    if (own) return own.line;
    const next = ends.find(({ entry }) => entry >= step);
    if (next && !messages.some((message) => message > step && message < next.entry)) return next.line;
    // The agent of this chat had stopped, or only wrote an answer, while its subagent went on.
    return ends.findLast(({ entry }) => entry < step)?.line;
  };
  const byLine = new Map<Line, Image[]>();
  for (const image of images) {
    const line = lineOf(image);
    if (line) byLine.set(line, [...(byLine.get(line) ?? []), image]);
  }
  return byLine;
}
