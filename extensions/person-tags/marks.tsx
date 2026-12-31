import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLocate } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect } from "react";
import { useTaggedSessions } from "./follow.ts";

export function TagMarks() {
  const sessions = [...useTaggedSessions()];
  useStyle(FOLD_STYLE + sessions.map((session) => rowStyle(session) + threadStyle(session)).join(""));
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
const TEXT = "color: var(--semantic-color-text-on-secondary-fill-warning);";

const NAME = `${TEXT} font-weight: 600;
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
  order: -1;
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
