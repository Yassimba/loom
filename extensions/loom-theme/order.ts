// The order people drag the sidebar's rows into. Pi still draws them in its own order; CSS `order` moves them.

export type Kind = "session" | "place" | "pinned";

/** Row ids in order, by `listOf` name. Holds only lists that someone arranged. */
export type Orders = Readonly<Record<string, readonly string[]>>;

/** Names a list. Use "" as the place of pinned chats. */
export function listOf(kind: Kind, place: string): string {
  return `${kind}:${place}`;
}

/** Puts `id` right before `before`, or last without one. */
export function placed(shown: readonly string[], id: string, before: string | undefined): readonly string[] {
  if (before === id) return shown;
  const rest = shown.filter((each) => each !== id);
  const at = before === undefined ? -1 : rest.indexOf(before);
  return at === -1 ? [...rest, id] : rest.toSpliced(at, 0, id);
}

/** The first `order` number of each kind. `layout.css` puts new chats before it, new projects and pins after. */
const START: Record<Kind, number> = { session: 1, place: 2_000_000, pinned: 1 };

/** Limits each rule to its own list, because a chat moved elsewhere stays in its old list's saved order. */
export function orderCss(orders: Orders): string {
  return Object.entries(orders)
    .flatMap(([list, ids]) => {
      const at = list.indexOf(":");
      const kind = list.slice(0, at) as Kind;
      const row =
        kind === "pinned"
          ? "[data-coding-pinned] [data-coding-pinned-item="
          : `[data-coding-level=${JSON.stringify(list.slice(at + 1))}]>ul>[data-coding-item=`;
      return ids.map((id, i) => `${row}${JSON.stringify(id)}]{order:${START[kind] + i}}`);
    })
    .join("\n");
}
