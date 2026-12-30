// "Mark as unread" and "Mark as read" in a chat's menu in the sidebar. Pi's own read mark on a chat only moves forward,
// so a chat already read gets a mark of ours beside it (own.ts), and its row is handed to Pi's row view as one not read:
// Pi draws the dot it draws for any unread chat. Opening the chat takes the mark back, and so does "Mark as read".

import { type Context, MyMarks, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ReadAt, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { CheckIcon, type PlainAccess, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import type { RailAction, RailRow, RailRowView, RowPresence } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentProps, type ComponentType, useEffect, useMemo } from "react";
import { DotIcon } from "./apps-icons.tsx";
import { messages } from "./messages.ts";
import { LeftUnread } from "./own.ts";
import { leftUnread, marksAs, type Seen } from "./unread.ts";

const NO_READ = [] as const;

/** The person's marks, while the sidebar is there (`MarksLink`): a menu item's `run` can hold nothing. */
let held: PlainAccess<typeof MyMarks> | undefined;

const marked = async (chat: WorkspaceId, mark: string, value: number, ctx: Context) => {
  // The menu says it, and stays open.
  if (held === undefined) throw new Error("Not ready yet. Try again.");
  await held.set({ workspace: chat, row: chat, mark, value }, ctx);
};

/** Holds the person's marks for the menu's items. Draws nothing. */
export function MarksLink() {
  const hold = useHeld(MyMarks, {}, NO_READ);
  const marks = hold.kind === "ready" ? hold.held.plain : undefined;
  useEffect(() => {
    if (marks === undefined) return;
    held = marks;
    return () => {
      if (held === marks) held = undefined;
    };
  }, [marks]);
  return null;
}

/** The row of a chat the person is let in to. */
export type ChatRow = Extract<RailRow, { readonly kind: "workspace" }> & {
  readonly presence: Extract<RowPresence, { readonly kind: "present" }>;
};

export const isChat = (row: RailRow): row is ChatRow =>
  row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name && row.presence.kind === "present";

/** What `row` says of its chat. */
function seen({ presence }: ChatRow): Seen {
  const [answeredAt, left] = [presence.summary?.answeredAt, presence.marks[LeftUnread.name]];
  return {
    status: markOf(presence),
    answeredAt: typeof answeredAt === "number" ? answeredAt : 0,
    left: typeof left === "number" ? left : 0,
  };
}

/** Pi's sidebar row `BuiltIn`, a chat marked as unread drawn as one. */
export function withLeftUnread(BuiltIn: ComponentType<ComponentProps<typeof RailRowView>>): ComponentType<ComponentProps<typeof RailRowView>> {
  return function Row({ row, model }) {
    const shown = useMemo((): RailRow => {
      if (!isChat(row) || !leftUnread(seen(row))) return row;
      return { ...row, presence: { ...row.presence, marks: { ...row.presence.marks, [ReadAt.name]: 0 } } };
    }, [row]);
    return <BuiltIn model={model} row={shown} />;
  };
}

const item = (as: "read" | "unread", run: (chat: WorkspaceId, answeredAt: number, ctx: Context) => Promise<void>) =>
  ({
    id: `yassimba.loom-theme.mark-${as}`,
    title: messages.message(as === "read" ? "markRead" : "markUnread"),
    icon: as === "read" ? CheckIcon : DotIcon,
    // After Pin.
    order: 5,
    appliesTo: (row) => isChat(row) && marksAs(seen(row)) === as,
    run: async (row, ctx) => {
      if (isChat(row)) await run(row.workspace, seen(row).answeredAt, ctx);
    },
  }) satisfies RailAction;

/** The menu's two items: a chat's row offers one of them, or neither. */
export const markActions: readonly RailAction[] = [
  item("unread", async (chat, answeredAt, ctx) => {
    await marked(chat, LeftUnread.name, answeredAt, ctx);
  }),
  item("read", async (chat, answeredAt, ctx) => {
    await Promise.all([marked(chat, ReadAt.name, answeredAt, ctx), marked(chat, LeftUnread.name, 0, ctx)]);
  }),
];

/** Chat `session` is opened: no longer left unread. One marked while it is open stays so until it is opened again. */
export function useOpened(session: SessionId): void {
  const hold = useHeld(MyMarks, {}, NO_READ);
  const marks = hold.kind === "ready" ? hold.held : undefined;
  const { overlap } = useAction(marks);
  useEffect(() => {
    if (marks === undefined) return;
    void overlap((ctx) => marks.plain.set({ workspace: session, row: session, mark: LeftUnread.name, value: 0 }, ctx));
  }, [marks, session, overlap]);
}
