import type { Look, Shown } from "../contract.web.ts";

const LOOKS = ["now", "uncommitted", "branch"] as const;

const lookIn = (text: string): Look | undefined => {
  const known = LOOKS.find((each) => each === text);
  if (known) return known;
  const [before, after, ...rest] = text.split("..");
  if (after === undefined || rest.length > 0) return undefined;
  return { ...(before && { before }), ...(after && { after }) };
};
const textOf = (look: Look) => (typeof look === "string" ? look : `${look.before ?? ""}..${look.after ?? ""}`);

/** A branch can have slashes in its name, which would split the address. */
export function parseShown([look, id]: readonly string[]): Shown | undefined {
  try {
    const known = look === undefined ? undefined : lookIn(decodeURIComponent(look));
    return known && { look: known, ...(id && { id: decodeURIComponent(id) }) };
  } catch {
    return undefined;
  }
}

export const formatShown = ({ look, id }: Shown): string[] => [textOf(look), ...(id ? [id] : [])].map(encodeURIComponent);
