// Pi's own "Zoom the pane" acts only from inside a session's panes. This takes the same command, with the keys the
// person gave it, on a page without panes and in a terminal too.
import { type Command, useCommand, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { CommandScopeProvider, commandsAt, runCommand, useCommandsVersion, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";

// Pi doesn't export its command, and finds a handler by the id alone.
const Zoom = { id: "pi.layout.zoom" } as Command;

/** Mounted for the page's life, so its handler comes after every other: Pi's own runs first. */
export function ZoomAnywhere() {
  const route = useRoute();
  const place = JSON.stringify(route.kind === "target" || route.kind === "at" ? route.target : route);
  const narrow = useNarrowViewport();
  const [zoomed, setZoomed] = useState(false);
  // Another page starts without zoom.
  useEffect(() => () => setZoomed(false), [place]);
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute("data-page-zoomed", zoomed && !narrow);
    return () => document.documentElement.removeAttribute("data-page-zoomed");
  }, [zoomed, narrow]);
  const zoom = useCallback(() => {
    const panes = document.querySelector("[data-coding-area] [data-pane-layout]");
    if (!panes) return setZoomed((now) => !now);
    const own = commandsAt(panes).find(({ command, scope }) => command === Zoom.id && scope.kind !== "page");
    if (own) runCommand(Zoom.id, () => own.handler.run(undefined), undefined);
  }, []);
  useCommand(Zoom, narrow ? undefined : zoom);
  return narrow ? null : <ZoomInTerminal zoom={zoom} />;
}

const unmarked = () => undefined;

/** A terminal keeps keys such as Ctrl+Space for its program, but for commands handled in its own scope: so handle it there. */
function ZoomInTerminal({ zoom }: { zoom: () => void }) {
  useCommandsVersion();
  const [focused, setFocused] = useState(document.activeElement);
  useEffect(() => {
    const moved = () => setFocused(document.activeElement);
    document.addEventListener("focusin", moved);
    return () => document.removeEventListener("focusin", moved);
  }, []);
  const scope = commandsAt(focused).find((each) => each.scope.keeps)?.scope;
  return (
    scope && (
      <CommandScopeProvider scope={{ scope, ref: unmarked }}>
        <Handler zoom={zoom} />
      </CommandScopeProvider>
    )
  );
}

function Handler({ zoom }: { zoom: () => void }) {
  useCommand(Zoom, zoom);
  return null;
}
