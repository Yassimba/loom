// Which way a chat's menu can mark it, as a plain rule; unread.tsx acts on it.

import type { SessionStatus } from "@earendil-works/pi-roam/v1/web/sessions";

/** What a chat's row says: its status as Pi reads it, its newest answer's time (0: none), the one left unread (0: none). */
export type Seen = {
  readonly status: SessionStatus;
  readonly answeredAt: number;
  readonly left: number;
};

/** Whether a chat Pi takes for read was marked as unread since: with its newest answer still the one it had then. */
export function leftUnread({ status, answeredAt, left }: Seen): boolean {
  return status === "idle" && answeredAt > 0 && left === answeredAt;
}

/** What the menu offers to mark a chat as; nothing with no answer yet, at work, or failed: its mark says that. */
export function marksAs(chat: Seen): "read" | "unread" | undefined {
  if (chat.status === "unread" || leftUnread(chat)) return "read";
  return chat.status === "idle" && chat.answeredAt > 0 ? "unread" : undefined;
}
