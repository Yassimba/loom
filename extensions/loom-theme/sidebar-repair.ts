// Going back in Safari can lose the page's place in its history: `navigation.currentEntry` is then null for good. Pi keeps showing
// the old page, and its sheets, such as the phone's sidebar, no longer open and don't say why. Loading the page again repairs it.
// https://github.com/dhoulb/shelving/issues/547

/** In this tab's storage while the page loads again to open its sidebar. */
const REOPEN = "yassimba.loom-theme.open-sidebar";
/** Pi's own button and ours (`phone-foot.tsx`). */
const BUTTONS = "[data-coding-rail-open], [data-loom-sidebar]";
const STEP = 100;

const isOpen = () => document.querySelector("[data-coding-drawer]") !== null;

/** Loads the page again when it is broken, or when a tap on a sidebar button opens nothing. Call the result to stop. */
export function repairSidebar(open: () => void): () => void {
  const stop = new AbortController();
  const { signal } = stop;
  let timer: ReturnType<typeof setInterval> | undefined;
  /** Waits up to `ms` for the sidebar, and calls `meanwhile` until then. */
  const waitForSidebar = (ms: number, meanwhile: () => void, failed: () => void) => {
    clearInterval(timer);
    let left = ms / STEP;
    timer = setInterval(() => {
      if (!isOpen() && left-- > 0) return meanwhile();
      clearInterval(timer);
      if (!isOpen()) failed();
    }, STEP);
  };
  const reloadWhenLost = () => {
    if (document.visibilityState === "visible" && window.navigation.currentEntry === null) location.reload();
  };
  const onClick = ({ target }: MouseEvent) => {
    if (!(target instanceof Element) || target.closest(BUTTONS) === null || isOpen()) return;
    const repair = () => {
      sessionStorage.setItem(REOPEN, "");
      location.reload();
    };
    if (window.navigation.currentEntry === null) repair();
    else waitForSidebar(1000, () => {}, repair);
  };
  window.addEventListener("popstate", reloadWhenLost, { signal });
  document.addEventListener("visibilitychange", reloadWhenLost, { signal });
  window.addEventListener("click", onClick, { capture: true, signal });
  if (sessionStorage.getItem(REOPEN) !== null) {
    sessionStorage.removeItem(REOPEN);
    // Pi may still be starting. If this fails too, another load won't help.
    waitForSidebar(10_000, open, () => {});
  }
  return () => {
    stop.abort();
    clearInterval(timer);
  };
}
