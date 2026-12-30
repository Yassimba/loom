import type { SessionStatus } from "@earendil-works/pi-roam/v1/web/sessions";

/** `answeredAt`: when the newest answer came. `left`: the `LeftUnread` mark. Both are 0 for none. */
export type Seen = {
  readonly status: SessionStatus;
  readonly answeredAt: number;
  readonly left: number;
};

/** Whether the person marked a read chat as unread and no newer answer came since. */
export function leftUnread({ status, answeredAt, left }: Seen): boolean {
  return status === "idle" && answeredAt > 0 && left === answeredAt;
}

/** What the menu offers. Nothing for a chat that is working, failed or has no answer. */
export function marksAs(chat: Seen): "read" | "unread" | undefined {
  if (chat.status === "unread" || leftUnread(chat)) return "read";
  return chat.status === "idle" && chat.answeredAt > 0 ? "unread" : undefined;
}
