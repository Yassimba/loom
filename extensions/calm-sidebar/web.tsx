import { defineFacet } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import "./calm-sidebar.css";

// Only a look: Threads is someone else's plugin, so nothing of it is copied or replaced here.
export default defineFacet((_host, self) => pageHold(self, Tooltips));

const TOOLS =
  'nav[data-coding-rail]:has([role="tablist"]) > [data-coding-rail-actions] :is(a, button)[data-icon-start]:not([title], [data-command-menu-button])';

/** The stylesheet leaves the tools at the top their icon alone: their words show under the pointer. */
function Tooltips() {
  useEffect(() => {
    const name = () => {
      for (const tool of document.querySelectorAll<HTMLElement>(TOOLS)) tool.title = tool.textContent.trim();
    };
    const observer = new MutationObserver(name);
    observer.observe(document.body, { childList: true, subtree: true });
    name();
    return () => observer.disconnect();
  }, []);
  return null;
}
