// Gives a phone's browser bar the page's color. Pi sets its own grey there, which shows as a strip above this theme.

import { useLayoutEffect } from "react";

export function BarColor() {
  useLayoutEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    const follow = () => {
      meta.content = getComputedStyle(document.documentElement).backgroundColor;
      // The browser uses the first match in the head, and Pi also puts its own first.
      document.head.prepend(meta);
    };
    follow();
    const chosen = new MutationObserver(follow);
    chosen.observe(document.documentElement, { attributes: true, attributeFilter: ["data-color-scheme"] });
    const device = matchMedia("(prefers-color-scheme: dark)");
    device.addEventListener("change", follow);
    return () => {
      chosen.disconnect();
      device.removeEventListener("change", follow);
      meta.remove();
    };
  }, []);
  return null;
}
