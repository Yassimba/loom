// The messages between Pi's page and a drawing. Projections calls this its embedding bridge, version 1:
// https://github.com/githubnext/projections/blob/main/docs/contracts/embedding-bridge.md
const PROTOCOL = { protocol: "projections-embed", version: 1 } as const;

export type Colors = Readonly<Record<"background" | "text" | "muted" | "border" | "accent" | "focus", string>>;

export const hello = { ...PROTOCOL, type: "hello" } as const;
export const theme = (isDark: boolean, colors: Colors) => ({ ...PROTOCOL, type: "theme", colorMode: isDark ? "dark" : "light", colors }) as const;

export type Heard =
  | { readonly kind: "empty" }
  /** What Projections says about the clicked item. Closing it keeps the item selected. */
  | { readonly kind: "details"; readonly isOpen: boolean }
  | { readonly kind: "ready"; readonly title: string }
  /** Without a label nothing is selected any more. */
  | { readonly kind: "selection"; readonly label: string | undefined };

/** What a frame says. Its words are only ever shown as text. */
export function heard(data: unknown): Heard | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const said = data as Record<string, unknown>;
  if (said.projectionsFrame === "empty") return { kind: "empty" };
  if (said.projectionsFrame === "details") return { kind: "details", isOpen: said.isOpen === true };
  if (said.protocol !== PROTOCOL.protocol || said.version !== PROTOCOL.version) return undefined;
  if (said.type === "selection") return { kind: "selection", label: typeof said.label === "string" ? said.label : undefined };
  if (said.type !== "ready") return undefined;
  const title = (said.projection as { title?: unknown } | undefined)?.title;
  return { kind: "ready", title: typeof title === "string" ? title : "" };
}
