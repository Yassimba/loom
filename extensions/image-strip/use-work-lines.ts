import { type RefObject, useLayoutEffect, useState } from "react";
import type { WorkLine } from "./src/work.ts";

type Line = WorkLine & { readonly row: HTMLElement };

/** `run:` is the line of some steps, `s:` is a step with a line of its own. */
const STEP = /^(?:run|s):(.+)$/;

/** The lines about an agent's work in the chat above `marker`, which is in its message box. */
export function useWorkLines(marker: RefObject<HTMLElement | null>): { readonly lines: readonly Line[]; readonly found: boolean } {
  const [lines, setLines] = useState<readonly Line[]>([]);
  const [chat, setChat] = useState<Element | null>(null);
  useLayoutEffect(() => setChat(marker.current?.closest("[data-attach-drop]") ?? null), [marker]);
  useLayoutEffect(() => {
    if (!chat) return;
    const read = () => {
      const rows = chat.querySelector("[data-transcript-scroller]")?.firstElementChild?.children ?? [];
      const next = [...rows].flatMap((row): Line[] => {
        const step = row instanceof HTMLElement && row.dataset.scrollAnchor?.match(STEP)?.[1];
        return step ? [{ row, step }] : [];
      });
      setLines((now) => (now.length === next.length && now.every(({ row, step }, at) => row === next[at]?.row && step === next[at].step) ? now : next));
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(chat, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-scroll-anchor"] });
    return () => observer.disconnect();
  }, [chat]);
  return { lines, found: chat !== null };
}
