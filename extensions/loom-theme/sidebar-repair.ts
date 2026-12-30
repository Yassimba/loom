// Opens the phone's sidebar. Going back in Safari can lose the page's place in its history: `navigation.currentEntry` is then null
// for good. Pi keeps showing the old page, and its sheets, such as this sidebar, no longer open. Loading the page again repairs it.
// https://github.com/dhoulb/shelving/issues/547

/** In this tab's storage while the page loads again to open its sidebar. */
const REOPEN = "yassimba.loom-theme.open-sidebar";
const PI_BUTTON = "[data-coding-rail-open]";
const STEP = 100;

const isLost = () => window.navigation.currentEntry === null;

/** Presses Pi's own button, because inside Radius Pi's command for it can't be reached from here. */
export const openSidebar = (): void => document.querySelector<HTMLElement>(PI_BUTTON)?.click();

/** Loads the page again when it is broken. Call the result to stop. */
export function repairSidebar(): () => void {
  const stop = new AbortController();
  const { signal } = stop;
  const reloadWhenLost = () => {
    if (document.visibilityState === "visible" && isLost()) location.reload();
  };
  const onClick = ({ target }: MouseEvent) => {
    if (!isLost() || !(target instanceof Element) || target.closest(PI_BUTTON) === null) return;
    sessionStorage.setItem(REOPEN, "");
    location.reload();
  };
  window.addEventListener("popstate", reloadWhenLost, { signal });
  document.addEventListener("visibilitychange", reloadWhenLost, { signal });
  window.addEventListener("click", onClick, { capture: true, signal });
  if (sessionStorage.getItem(REOPEN) === null) return () => stop.abort();

  sessionStorage.removeItem(REOPEN);
  // Pi may still be starting.
  let tries = 100;
  const timer = setInterval(() => {
    if (document.querySelector("[data-coding-drawer]") !== null || isLost() || tries-- === 0) clearInterval(timer);
    else openSidebar();
  }, STEP);
  return () => {
    stop.abort();
    clearInterval(timer);
  };
}
