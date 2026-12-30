// Rules for the launcher, the pins and the title bar's buttons, without Pi or React.
//
// Another plugin joins the launcher's Apps with a field on its `SessionParts` entry, so neither plugin needs the other:
//
//   { ...sidePart({ … }), bundleApp: { order: 20, whole: { app: MyApp, open, leave } } }
//
// Lower `order` comes first. `whole` is for an app that also has a full-screen page: `app` is the id that `useDrawingApp()`
// returns there, `open()` goes to the page and `leave()` goes back.

export type Whole = { readonly app: string; readonly open: () => void; readonly leave: () => void };

export type BundleApp = { readonly order: number; readonly whole: Whole | undefined };

/** The fields of a `SessionParts` entry that the launcher reads. */
export type Entry = {
  readonly slot: string;
  readonly part: string;
  readonly opens?: unknown;
  readonly bundleApp?: unknown;
};

/** Reads `bundleApp`, or `undefined` if it is missing or invalid. */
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

/** `app` is `undefined` for Pi's own views. */
export type Row<E> = { readonly entry: E; readonly app: BundleApp | undefined };

/** Lists what Coding's "+" menu offers, without the launcher (`self`): apps by `order`, then the other views. */
export function rowsOf<E extends Entry>(entries: readonly E[], self: string): { readonly apps: readonly Row<E>[]; readonly views: readonly Row<E>[] } {
  const rows = entries.filter((entry) => entry.slot === "side" && entry.opens === "menu" && entry.part !== self).map((entry) => ({ entry, app: appOf(entry) }));
  const apps = rows.filter((row) => row.app !== undefined);
  apps.sort((a, b) => (a.app?.order ?? 0) - (b.app?.order ?? 0));
  return { apps, views: rows.filter((row) => row.app === undefined) };
}

export const PINS_MAX = 12;

/** Reads the stored pins and drops invalid ones and repeats. */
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

/** Pins or unpins `part`. Past the limit, drops the oldest pin. */
export function withPin(pins: readonly string[], part: string): readonly string[] {
  if (pins.includes(part)) return pins.filter((each) => each !== part);
  return [...pins, part].slice(-PINS_MAX);
}

/** The part that a `side:<part>` pane shows. `undefined` for other panes, and for parts with a tab per item, such as open files. */
export function partOfPane(pane: string): string | undefined {
  if (!pane.startsWith("side:")) return undefined;
  const part = pane.slice("side:".length);
  return part === "" || part.includes("/") ? undefined : part;
}

/**
 * `views` counts every open view but the chat, launcher included. `beside` counts those outside the chat's group, `hidden` says
 * whether they are hidden, and `chat` whether the chat is shown. On a phone `beside` is 0 and `hidden` is false.
 */
export type Area = {
  readonly phone: boolean;
  readonly views: number;
  readonly beside: number;
  readonly hidden: boolean;
  readonly chat: boolean;
};

/** On a phone, a view shows in place of the chat, not beside it. */
export function panelPressed(at: Area): boolean {
  if (at.phone) return !at.chat;
  return at.beside > 0 && !at.hidden;
}

/** What a press of the right panel's button does. `apart` puts views that are tabs of the chat's group beside it again. */
export function panelDoes(at: Area): "launcher" | "apart" | "show" | "hide" | "chat" | "last" {
  if (at.phone) return at.chat ? (at.views > 0 ? "last" : "launcher") : "chat";
  if (at.views === 0) return "launcher";
  if (at.beside === 0) return "apart";
  return at.hidden ? "show" : "hide";
}

/** `area`: a session is open. `shown`: the app's pane is visible. `whole`: the app has a full-screen page. `inWhole`: that page is open. */
export type PinAt = {
  readonly area: boolean;
  readonly shown: boolean;
  readonly whole: boolean;
  readonly inWhole: boolean;
};

/** What a press of a pinned app's button does. For `none`, the button is not drawn. */
export function pinDoes(at: PinAt): "leave" | "close" | "open" | "whole" | "none" {
  if (at.whole && at.inWhole) return "leave";
  if (at.area) return at.shown ? "close" : "open";
  return at.whole ? "whole" : "none";
}

export function pinPressed(at: PinAt): boolean {
  return (at.whole && at.inWhole) || (at.area && at.shown);
}

/** Formats the content area's left edge for CSS: whole pixels, never below 0. */
export function edgeOf(left: number): string {
  return `${Number.isFinite(left) ? Math.max(0, Math.round(left)) : 0}px`;
}
