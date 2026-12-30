import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLocate } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect } from "react";
import { useTaggedSessions } from "./follow.ts";

// Pi and Threads draw the sidebar's rows, and neither lets another plugin add to a session's: a tag shows on them by style.

/** Highlights the sessions someone tagged you in, and each folder that is closed over one. */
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

/** For the button of a fold another plugin draws, the name in it marked `data-tag-name`: highlights it while it is closed. */
export const tagFold = (tagged: boolean) => (tagged ? { "data-tag-fold": "" } : {});

/** Highlights each of `folders`, rows of Pi's own, while it is closed. */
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

/** Another Pi chooses the ids of its sessions, so they are escaped. */
const rowStyle = (place: WorkspaceId) => `:has(> [data-coding-row="${CSS.escape(place)}"]) {
  ${FILL}
  > span { ${TEXT} }
  [data-coding-row-name] { ${NAME} }
}`;

/** Threads draws two lines around Pi's one, so the fill is theirs. A tagged session is the first of its group there. */
const threadStyle = (session: SessionId) => `li:has(> [data-threads-row="${CSS.escape(session)}"]) {
  order: -1;
  > [data-threads-row] { ${FILL} }
  :has(> [data-coding-row]) { background: none; }
}`;

/** Roam's page allows no `<style>`. */
function useStyle(css: string) {
  useLayoutEffect(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets.push(sheet);
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
    };
  }, [css]);
}
