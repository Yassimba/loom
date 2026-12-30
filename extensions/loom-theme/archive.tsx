// Archive on a chat's row, beside its ⋯: one button, drawn into the row the pointer or the keyboard is on. It calls what
// the row menu's Archive calls. A pinned chat keeps Archive in its menu: its row doesn't say which place it is in.

import { IconButton } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useLinks, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/** The Archive row's icon, as `icons.ts` draws it. */
const ARCHIVE = "M3 3h18a1 1 0 0 1 1 1v3a1 1 0 0 1 -1 1h-18a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1zM4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4";

type Row = {
  readonly chat: WorkspaceId;
  readonly place: WorkspaceId;
  readonly name: string;
  readonly link: Element | null;
  /** Where ⋯ is. */
  readonly end: Element;
};

/** The chat row `target` is in, if any. */
function rowAt(target: EventTarget | null): Row | undefined {
  const item = target instanceof Element ? target.closest<HTMLElement>("[data-coding-item]") : null;
  if (item?.dataset["codingItemOf"] !== "session") return undefined;
  const place = item.parentElement?.closest<HTMLElement>("[data-coding-level]")?.dataset["codingLevel"];
  const end = item.querySelector("[data-coding-more]")?.parentElement;
  if (place === undefined || !end) return undefined;
  const name = item.querySelector("[data-coding-row-name]")?.textContent ?? "";
  return {
    chat: item.dataset["codingItem"] as WorkspaceId,
    place: place as WorkspaceId,
    name,
    link: item.querySelector("[data-coding-row]"),
    end,
  };
}

export function RowArchive({ model }: { readonly model: RailModel }) {
  const narrow = useNarrowViewport();
  const [row, setRow] = useState<Row>();
  useEffect(() => {
    const at = ({ target }: Event) => {
      const next = rowAt(target);
      setRow((last) => (last?.end === next?.end ? last : next));
    };
    document.addEventListener("pointerover", at);
    document.addEventListener("focusin", at);
    return () => {
      document.removeEventListener("pointerover", at);
      document.removeEventListener("focusin", at);
    };
  }, []);
  return narrow || row === undefined ? null : createPortal(<Archive key={row.chat} model={model} row={row} />, row.end);
}

function Archive({ model, row }: { readonly model: RailModel; readonly row: Row }) {
  const links = useLinks();
  const action = useAction();
  const facts = model.source.useFacts(row.place);
  const move = facts.kind === "ready" ? facts.value.may.move : undefined;
  if (move === undefined) return null;
  const label = action.error ?? `Archive ${row.name}`;
  return (
    <IconButton
      aria-label={label}
      data-frame-archive=""
      density="compact"
      hierarchy="tertiary"
      onClick={() =>
        action.run((ctx) => {
          // The open chat's place takes the page first, as with the menu's Archive.
          if (row.link?.getAttribute("aria-current") === "page") links.replace({ kind: "workspace", workspace: row.place });
          return move.archiveWorkspace({ workspace: row.chat, archived: true }, ctx);
        })
      }
      title={label}
    >
      <svg
        aria-hidden="true"
        data-frame-icon=""
        fill="none"
        height={20}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.75}
        viewBox="0 0 24 24"
        width={20}
      >
        <path d={ARCHIVE} />
      </svg>
    </IconButton>
  );
}
