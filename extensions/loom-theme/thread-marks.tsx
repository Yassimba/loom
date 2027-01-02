// What the sidebar's rows show beside their name: the beads and pull requests of a chat, whether it waits for you, the orb of a
// working chat, and the color of a project. Pi and Threads draw the row itself, so portals put these in it.

import { sessionOf } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { createPortal, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentProps, type ComponentType, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BeadDoneIcon, BeadIcon, PullIcon } from "./apps-icons.tsx";
import { openBead } from "./bead-door.tsx";
import { useAsks, useChatBeads } from "./chat-facts.tsx";
import { type Pull, SessionPulls } from "./chat-pulls.ts";
import { messages } from "./messages.ts";
import { hue } from "./project-color.ts";
import { type ChatRow, isChat } from "./unread.tsx";

type RowProps = ComponentProps<typeof RailRowView>;
type ChatProps = { readonly row: ChatRow; readonly href: string };

const PULLS = ["pulls"] as const;
/** The state that a chat with several pull requests shows. */
const RANK: readonly Pull["state"][] = ["open", "draft", "merged", "closed"];

export function withMarks(Row: ComponentType<RowProps>): ComponentType<RowProps> {
  return function MarkedRow(props) {
    const { row, model } = props;
    return (
      <>
        <Row {...props} />
        {isChat(row) ? <ChatMarks href={model.linkOf(row)} row={row} /> : null}
        {row.kind === "workspace" && row.workspaceKind === Project.name ? <ProjectMarks name={row.name} project={row.workspace} /> : null}
      </>
    );
  };
}

/** Tells the filter which project the row is of. */
function writeProject(anchor: Element | null, project: string | undefined): void {
  const item = anchor?.closest("li");
  if (item && project !== undefined) item.dataset["loomIn"] = project;
}

function ChatMarks({ row, href }: ChatProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<{ readonly line: Element; readonly threads: boolean }>();
  const project = row.path.at(-2);
  useLayoutEffect(() => {
    writeProject(anchor.current, project);
    const thread = anchor.current?.closest("[data-threads-row]");
    const line = thread ?? anchor.current?.parentElement?.firstElementChild;
    if (line) setPlace({ line, threads: Boolean(thread) });
  }, [project]);
  return (
    <>
      <span hidden ref={anchor} />
      {place === undefined ? null : place.threads ? (
        createPortal(<ThreadMarks href={href} row={row} />, place.line)
      ) : (
        <TreeMarks href={href} line={place.line} row={row} />
      )}
    </>
  );
}

/** Threads itself shows the pull requests and what waits for you, and Pi's own row has an orb already. */
function ThreadMarks({ row, href }: ChatProps) {
  return (
    <>
      {markOf(row.presence) === "working" ? <span aria-hidden data-loom-row-orb="" data-working="" /> : null}
      <BeadMark href={href} row={row} />
    </>
  );
}

function TreeMarks({ line, row, href }: ChatProps & { readonly line: Element }) {
  const { t } = useMessages(messages);
  const asks = useAsks(row.workspace);
  const status = asks ? line.querySelector("[data-coding-status]") : null;
  return (
    <>
      {createPortal(
        <span data-loom-tracked="">
          <BeadMark href={href} row={row} />
          <PullMark row={row} />
        </span>,
        line,
      )}
      {status ? createPortal(<span aria-label={t("needs")} data-loom-asks="" role="img" title={t("needs")} />, status) : null}
    </>
  );
}

/** Opens the chat with the bead beside it. */
function BeadMark({ row, href }: ChatProps) {
  const { t } = useMessages(messages);
  const beads = useChatBeads(row.workspace);
  const [first] = beads;
  if (first === undefined) return null;
  const done = first.group === "done";
  const title = beads.map((bead) => `${t(bead.group === "done" ? "beadDone" : "beadOpen")}: ${bead.title}`).join("\n");
  return (
    <a
      aria-label={title}
      data-loom-bead={done ? "done" : "open"}
      href={href}
      onClick={(event) => {
        // With a key held, the browser opens the chat in a new tab.
        if (!(event.metaKey || event.ctrlKey || event.shiftKey)) openBead(row.workspace, first.id);
      }}
      tabIndex={-1}
      title={title}
    >
      {done ? <BeadDoneIcon /> : <BeadIcon />}
    </a>
  );
}

function PullMark({ row }: { readonly row: ChatRow }) {
  const params = useMemo(() => ({ session: sessionOf(row.workspace) }), [row.workspace]);
  const hold = useHeld(SessionPulls, params, PULLS);
  const pulls = hold.kind === "ready" ? [...hold.held.data.pulls.rows].sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state)) : [];
  const [first] = pulls;
  if (first === undefined) return null;
  const title = pulls.map(({ number, title, repo, state }) => `#${number} ${title || repo} (${state})`).join("\n");
  return (
    <a aria-label={title} data-loom-pull={first.state} href={first.url} rel="noreferrer" target="_blank" title={title}>
      <PullIcon />
    </a>
  );
}

/** Gives the folder of a project the color of its badge in Threads. */
function ProjectMarks({ name, project }: { readonly name: string; readonly project: string }) {
  const anchor = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    writeProject(anchor.current, project);
    const line = anchor.current?.parentElement?.firstElementChild;
    if (!(line instanceof HTMLElement)) return;
    line.style.setProperty("--project-hue", `${hue(name)}`);
    return () => {
      line.style.removeProperty("--project-hue");
    };
  }, [name, project]);
  return <span hidden ref={anchor} />;
}
