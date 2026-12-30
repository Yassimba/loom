// The order people drag the sidebar's rows into: plain data, and the stylesheet that shows it. Pi keeps drawing its rows
// in its own order; each list is a flex column, so `order` alone puts a row elsewhere (`layout.css` places the rest).

/** Rows that share an order: a place's chats, its projects, the pinned chats. */
export type Kind = "session" | "place" | "pinned";

/** The rows' ids in their order, by list (`listOf`). A list nobody arranged is not in it. */
export type Orders = Readonly<Record<string, readonly string[]>>;

/** The list of the rows of `kind` in `place` (the pinned chats are in none: ""). */
export function listOf(kind: Kind, place: string): string {
  return `${kind}:${place}`;
}

/** `shown` with `id` right before `before`, or last without one. */
export function placed(shown: readonly string[], id: string, before: string | undefined): readonly string[] {
  if (before === id) return shown;
  const rest = shown.filter((each) => each !== id);
  const at = before === undefined ? -1 : rest.indexOf(before);
  return at === -1 ? [...rest, id] : rest.toSpliced(at, 0, id);
}

/** Where each kind's arranged rows start. `layout.css` puts new chats before theirs, new projects and pins after. */
const START: Record<Kind, number> = { session: 1, place: 2_000_000, pinned: 1 };

/** The stylesheet that shows `orders`: each only in its own list, as a chat moved elsewhere is still in its old one's. */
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
