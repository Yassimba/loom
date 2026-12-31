// Adds an Archive button to the chat row that has the pointer or the focus. Pinned chats get none, because their row doesn't
// say which place they are in.

import { IconButton } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useLinks, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArchiveIcon } from "./apps-icons.tsx";

type Row = {
  readonly chat: WorkspaceId;
  readonly place: WorkspaceId;
  readonly name: string;
  readonly link: Element | null;
  /** The element that holds the ⋯ button. */
  readonly end: Element;
};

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
          // Leave the open chat before archiving it, as Pi's own Archive does.
          if (row.link?.getAttribute("aria-current") === "page") links.replace({ kind: "workspace", workspace: row.place });
          return move.archiveWorkspace({ workspace: row.chat, archived: true }, ctx);
        })
      }
      title={label}
    >
      <ArchiveIcon />
    </IconButton>
  );
}
