// The apps beside the chat, as plain rules: which of a session's side entries the launcher lists and in what order,
// which are pinned, and what the title bar's buttons do and read. Nothing of Pi or React in it; launcher.tsx and
// bar.tsx draw over it.
//
// A side entry of another plugin says "I am one of the bundle's apps" with a plain field on the entry it gives
// `SessionParts`, read here as input (`appOf`):
//
//   { ...sidePart({ … }), bundleApp: { order: 20, whole: { app: MyApp, open, leave } } }
//
// `order` places it among the apps (lower first). `whole`, where the app has a full-screen form: `app` is that app's
// id (what Pi's `useDrawingApp()` answers while it draws the page), `open()` goes to it and `leave()` goes back from
// it. No registry and no import between plugins: an app's plugin loads the same with this plugin off.

/** An app's full-screen form (see the file's head). */
export type Whole = { readonly app: string; readonly open: () => void; readonly leave: () => void };

/** What a side entry's `bundleApp` field says (see the file's head). */
export type BundleApp = { readonly order: number; readonly whole: Whole | undefined };

/** What the launcher reads of a `SessionParts` entry; anything else is left where it is. */
export type Entry = {
  readonly slot: string;
  readonly part: string;
  readonly opens?: unknown;
  readonly bundleApp?: unknown;
};

/** `entry`'s `bundleApp` field, checked as input; `undefined` where it has none or the field is not one. */
export function appOf(entry: { readonly bundleApp?: unknown }): BundleApp | undefined {
  const field = entry.bundleApp;
  if (typeof field !== "object" || field === null) return undefined;
  const { order, whole } = field as { readonly order?: unknown; readonly whole?: unknown };
  if (typeof order !== "number" || !Number.isFinite(order)) return undefined;
  return { order, whole: wholeOf(whole) };
}

function wholeOf(whole: unknown): Whole | undefined {
  if (typeof whole !== "object" || whole === null) return undefined;
  const { app, open, leave } = whole as { readonly [name: string]: unknown };
  if (typeof app !== "string" || typeof open !== "function" || typeof leave !== "function") return undefined;
  return { app, open: open as () => void, leave: leave as () => void };
}

/** A row of the launcher: a side entry, and what it says of itself as an app (`undefined`: one of Pi's views). */
export type Row<E> = { readonly entry: E; readonly app: BundleApp | undefined };

/**
 * The launcher's rows from the registry's `entries`: the side entries the "+" menu offers but the launcher `self`,
 * the bundle's apps first by their order (ties in the registry's), then the others in the registry's order.
 */
export function rowsOf<E extends Entry>(entries: readonly E[], self: string): { readonly apps: readonly Row<E>[]; readonly views: readonly Row<E>[] } {
  const rows = entries.filter((entry) => entry.slot === "side" && entry.opens === "menu" && entry.part !== self).map((entry) => ({ entry, app: appOf(entry) }));
  const apps = rows.filter((row) => row.app !== undefined);
  // A stable sort: equal orders keep the registry's.
  apps.sort((a, b) => (a.app?.order ?? 0) - (b.app?.order ?? 0));
  return { apps, views: rows.filter((row) => row.app === undefined) };
}

/** The most pins kept: the bar has room for a handful. */
export const PINS_MAX = 12;

/** The pinned parts as kept in storage (`stored`, a JSON list of texts): checked as input, each once, in order. */
export function pinsOf(stored: string | null): readonly string[] {
  if (stored === null) return [];
  let read: unknown;
  try {
    read = JSON.parse(stored);
  } catch {
    return [];
  }
  if (!Array.isArray(read)) return [];
  const pins = read.filter((part): part is string => typeof part === "string" && part !== "" && part.length <= 200);
  return [...new Set(pins)].slice(0, PINS_MAX);
}

/** `pins` with `part` pinned (last) or, where it was, unpinned. One past the most kept drops the oldest. */
export function withPin(pins: readonly string[], part: string): readonly string[] {
  if (pins.includes(part)) return pins.filter((each) => each !== part);
  return [...pins, part].slice(-PINS_MAX);
}

/** The side entry a pane of Coding's area shows, where it is a one-tab entry's (`side:<part>`); else `undefined`. */
export function partOfPane(pane: string): string | undefined {
  if (!pane.startsWith("side:")) return undefined;
  const part = pane.slice("side:".length);
  return part === "" || part.includes("/") ? undefined : part;
}

/**
 * Where a session's area stands for the bar: `phone` (one view at a time), how many views are open but the chat
 * (`views`, the launcher among them), how many of them stand `beside` it (the others are tabs of its own group; 0 on a
 * phone), whether those are hidden (`hidden`, never on a phone) and whether the chat is the view shown (`chat`).
 */
export type Area = {
  readonly phone: boolean;
  readonly views: number;
  readonly beside: number;
  readonly hidden: boolean;
  readonly chat: boolean;
};

/** Whether the right-panel toggle reads pressed: views show beside the chat; on a phone, one shows in its place. */
export function panelPressed(at: Area): boolean {
  if (at.phone) return !at.chat;
  return at.beside > 0 && !at.hidden;
}

/**
 * What a press of the right-panel toggle does: with nothing open the `launcher`; with every view a tab of the chat's
 * group, those `apart` from it again; with views hidden `show` them; with views showing `hide` them. On a phone the
 * `chat` again while a view shows, else the `last` view, else the launcher.
 */
export function panelDoes(at: Area): "launcher" | "apart" | "show" | "hide" | "chat" | "last" {
  if (at.phone) return at.chat ? (at.views > 0 ? "last" : "launcher") : "chat";
  if (at.views === 0) return "launcher";
  if (at.beside === 0) return "apart";
  return at.hidden ? "show" : "hide";
}

/**
 * Where a pinned app stands: a session's area is on the page (`area`), the app's pane is the one it shows, unhidden
 * (`shown`), the app has a full-screen form (`whole`) and that form draws the page (`inWhole`).
 */
export type PinAt = {
  readonly area: boolean;
  readonly shown: boolean;
  readonly whole: boolean;
  readonly inWhole: boolean;
};

/**
 * What a press of a pinned app's button does: `leave` its full-screen form while that draws the page; beside a session
 * `close` its pane while it is the one shown, else `open` it there; with no session its `whole` form; `none` where it
 * has no such form (the button is not drawn).
 */
export function pinDoes(at: PinAt): "leave" | "close" | "open" | "whole" | "none" {
  if (at.whole && at.inWhole) return "leave";
  if (at.area) return at.shown ? "close" : "open";
  return at.whole ? "whole" : "none";
}

/** Whether a pinned app's button reads pressed: its pane shows, or its full-screen form does. */
export function pinPressed(at: PinAt): boolean {
  return (at.whole && at.inWhole) || (at.area && at.shown);
}

/**
 * Where the content area starts (`left`: its left edge in the window, px) as the length the stylesheet places the
 * sidebar's toggle by: whole pixels, never left of the window, `0px` for a measure that is no number.
 */
export function edgeOf(left: number): string {
  return `${Number.isFinite(left) ? Math.max(0, Math.round(left)) : 0}px`;
}
