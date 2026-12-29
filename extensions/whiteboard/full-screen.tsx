// The button that gives the board the whole window: Pi's own zoom of a pane, which also has a key.
import { type Command, useCommandKeys, useMessages } from "@earendil-works/pi-roam/v1/web";
import { commandsAt, runCommand } from "@earendil-works/pi-roam/v1/web/kit";
import { type RefObject, useCallback, useSyncExternalStore } from "react";
import styles from "./board.module.css";
import { messages } from "./messages.ts";

const ZoomPane: Command = { id: "pi.layout.zoom", title: messages.message("fullScreen") };

/** Draws nothing where the board is in no pane: on a phone, and on a page of its own. */
export function FullScreen({ board }: { readonly board: RefObject<HTMLElement | null> }) {
  const { t } = useMessages(messages);
  const keys = useCommandKeys(ZoomPane);
  const pane = useSyncExternalStore(
    onZoom,
    useCallback(() => {
      const group = board.current?.closest("[data-pane-group]");
      return group ? (group.hasAttribute("data-zoomed") ? "zoomed" : "beside") : undefined;
    }, [board]),
  );
  if (pane === undefined) return null;
  const label = t(pane === "zoomed" ? "exitFullScreen" : "fullScreen");
  return (
    <button
      type="button"
      className={styles.fullScreen}
      aria-label={label}
      title={keys ? `${label} ${keys}` : label}
      onClick={() => board.current && void toggle(board.current)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={pane === "zoomed" ? "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" : "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"} />
      </svg>
    </button>
  );
}

/** Pi's command acts on the pane in focus, and a press on a button gives its pane none: a press on the board does, a moment later. */
async function toggle(board: HTMLElement) {
  const focused = () => board.closest("[data-pane-group]")?.hasAttribute("data-focused");
  if (!focused()) board.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  for (let tries = 0; !focused(); tries++) {
    if (tries === 50) return;
    await new Promise((next) => setTimeout(next, 20));
  }
  const zoom = commandsAt(board).find(({ command }) => command === ZoomPane.id);
  if (zoom) runCommand(ZoomPane.id, () => zoom.handler.run(undefined), undefined);
}

function onZoom(changed: () => void) {
  const observer = new MutationObserver(changed);
  observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-zoomed", "data-pane-group"] });
  return () => observer.disconnect();
}
