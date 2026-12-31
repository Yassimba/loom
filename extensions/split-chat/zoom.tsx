// Pi's own "Zoom the pane" works only inside a session's panes. This makes the command and its keys also work on other
// pages and in terminals.
import { type Command, useCommand, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { CommandScopeProvider, commandsAt, runCommand, useCommandsVersion, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";

// Pi doesn't export this command, but the id is enough to find its handler.
const Zoom = { id: "pi.layout.zoom" } as Command;
const ZOOMED_PANE = '[data-coding-app="desktop"] [data-coding-area] [data-pane-group][data-zoomed]';

/** Mounted as long as the page, so that Pi's own handler comes first. */
export function ZoomAnywhere() {
  const route = useRoute();
  const place = JSON.stringify(route.kind === "target" || route.kind === "at" ? route.target : route);
  const narrow = useNarrowViewport();
  const [zoomed, setZoomed] = useState(false);
  useEffect(() => () => setZoomed(false), [place]);
  useLayoutEffect(() => {
    if (narrow) return;
    const page = document.documentElement;
    const mark = () => page.toggleAttribute("data-page-zoomed", zoomed || document.querySelector(ZOOMED_PANE) !== null);
    mark();
    // In CSS, `:has()` on the frame would find the pane too, but restyles the whole page for each word of an answer.
    const observer = new MutationObserver(mark);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-zoomed"] });
    return () => {
      observer.disconnect();
      page.removeAttribute("data-page-zoomed");
    };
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

/**
 * A terminal gives keys such as Ctrl+Space to its program, unless a command in its own scope handles them. So handle
 * them there.
 */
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
