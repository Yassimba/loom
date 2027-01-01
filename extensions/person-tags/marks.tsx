import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLocate } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect } from "react";
import { useTaggedSessions } from "./follow.ts";

export function TagMarks() {
  const sessions = [...useTaggedSessions()];
  useStyle(FOLD_STYLE + sessions.map((session) => rowStyle(session) + threadStyle(session)).join(""));
  const tagged = sessions.join(" ");
  // For Loom theme, which counts the rows of each group in Threads: a tagged one is above the groups.
  useLayoutEffect(() => {
    document.documentElement.dataset["taggedSessions"] = tagged;
    return () => {
      delete document.documentElement.dataset["taggedSessions"];
    };
  }, [tagged]);
  return sessions.map((session) => <FoldersOf key={session} session={session} />);
}

function FoldersOf({ session }: { session: SessionId }) {
  const located = useLocate({ kind: "workspace", workspace: session });
  useFolderMarks(located.kind === "ready" ? located.path.map(({ workspace }) => workspace).filter((place) => place !== session) : []);
  return null;
}

export const tagFold = (tagged: boolean) => (tagged ? { "data-tag-fold": "" } : {});

export function useFolderMarks(folders: readonly WorkspaceId[]) {
  useStyle(folders.map((folder) => `[data-coding-item="${CSS.escape(folder)}"]:not(:has([data-coding-level])) { ${rowStyle(folder)} }`).join(""));
}

const FILL = `background: var(--semantic-color-background-fill-secondary-warning);
  &:hover { background: var(--semantic-color-background-fill-secondary-warning-hover); }`;
// `!important`, here and below, because the sidebar styles of Loom theme are more specific.
const TEXT = "color: var(--semantic-color-text-on-secondary-fill-warning) !important;";

const NAME = `${TEXT} font-weight: 600 !important;
  &::before { content: "@" / "Tagged you:"; margin-inline-end: 0.4em; }`;

const FOLD_STYLE = `nav [data-tag-fold][aria-expanded="false"] {
  ${FILL}
  [data-tag-name] { ${NAME} }
}`;

const rowStyle = (place: WorkspaceId) => `:has(> [data-coding-row="${CSS.escape(place)}"]) {
  ${FILL}
  > span { ${TEXT} }
  [data-coding-row-name] { ${NAME} }
}`;

/** Threads wraps Pi's row in a bigger one, so color that one instead. */
const threadStyle = (session: SessionId) => `li:has(> [data-threads-row="${CSS.escape(session)}"]) {
  display: list-item !important;
  order: -1 !important;
  > [data-threads-row] { ${FILL} }
  :has(> [data-coding-row]) { background: none; }
}`;

/** Pi Roam's page blocks `<style>`. */
export function useStyle(css: string) {
  useLayoutEffect(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets.push(sheet);
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
    };
  }, [css]);
}
