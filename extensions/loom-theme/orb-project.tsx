// Gives each orb the color that Threads gives the chat's project. The orb is drawn outside React, so the components here
// keep each chat's project by its id.

import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useWorkspace } from "@earendil-works/pi-roam/v1/web";
import type { RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf, useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentProps, type ComponentType, useLayoutEffect } from "react";
import { type Color, colorOf } from "./project-color.ts";
import { isChat } from "./unread.tsx";

const INFO = ["info"] as const;

const projects = new Map<string, string>();
let onChange: (() => void) | undefined;

/** Calls `changed` when a chat's project becomes known or gets another name. */
export function followProjects(changed: () => void): () => void {
  onChange = changed;
  return () => {
    onChange = undefined;
  };
}

/** None for an orb of no project. */
export function colorFor(orb: Element, dark: boolean): Color | undefined {
  const project = projectOf(orb);
  return project === undefined ? undefined : colorOf(project, dark);
}

function projectOf(orb: Element): string | undefined {
  const named = orb.closest<HTMLElement>("[data-loom-project]");
  if (named !== null) return named.dataset["loomProject"];
  const row = orb.closest("[data-threads-row], [data-coding-item], [data-coding-pinned-item]")?.querySelector<HTMLElement>("[data-coding-row]");
  if (row) return projects.get(row.dataset["codingRow"] ?? "");
  if (orb.closest("[data-coding-rail]") !== null) return undefined;
  // In a chat: beside another chat, the nearest message box is its own.
  for (let around = orb.parentElement; around !== null; around = around.parentElement) {
    const chat = around.querySelector<HTMLElement>("[data-loom-chat]");
    if (chat !== null) return projects.get(chat.dataset["loomChat"] ?? "");
  }
  return undefined;
}

/** Colors the orbs in an open chat. */
export function ChatColor({ session }: { readonly session: SessionId }) {
  return (
    <span data-loom-chat={session} hidden>
      <ProjectOf session={session} />
    </span>
  );
}

/** Colors the orb of a working chat in the sidebar. */
export function withColor(Row: ComponentType<ComponentProps<typeof RailRowView>>): ComponentType<ComponentProps<typeof RailRowView>> {
  return function ColoredRow(props) {
    const { row } = props;
    return (
      <>
        <Row {...props} />
        {isChat(row) && markOf(row.presence) === "working" ? <ProjectOf session={sessionOf(row.workspace)} /> : null}
      </>
    );
  };
}

function ProjectOf({ session }: { readonly session: SessionId }) {
  const own = useWorkspace(session, INFO);
  const parent = own.kind === "ready" ? own.held.data.info.parent : null;
  return parent === null ? null : <PlaceName place={parent} session={session} />;
}

function PlaceName({ session, place }: { readonly session: SessionId; readonly place: WorkspaceId }) {
  const held = useWorkspace(place, INFO);
  if (held.kind !== "ready") return null;
  const { name, parent } = held.held.data.info;
  // Only Pi itself has no parent.
  return parent === null ? <FolderName session={session} /> : <Known name={name} session={session} />;
}

/** Outside a project, Threads uses the name of the chat's folder. A chat without one works in a folder named by its id. */
function FolderName({ session }: { readonly session: SessionId }) {
  const where = useConversationLocation(session, undefined);
  const folder = where.kind === "ready" ? where.chosen?.folder.split(/[/\\]/).findLast((part) => part !== "") : undefined;
  return <Known name={folder === session ? undefined : folder} session={session} />;
}

function Known({ session, name }: { readonly session: SessionId; readonly name: string | undefined }) {
  useLayoutEffect(() => {
    // The name stays when this unmounts, because the sidebar and the chat share it.
    if (name === undefined) projects.delete(session);
    else projects.set(session, name);
    onChange?.();
  }, [session, name]);
  return null;
}
