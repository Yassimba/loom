import { useEffect } from "react";

const TOOLS =
  'nav[data-coding-rail]:has([role="tablist"]) > [data-coding-rail-actions] :is(a, button)[data-icon-start]:not([title], [data-command-menu-button])';

/** Adds tooltips to the buttons above Threads, because `threads.css` hides their words. */
export function ThreadsTooltips() {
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
