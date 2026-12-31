import { ThingsList, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MentionPart, mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { RailMenus, RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf, SessionMark, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type RemoteSession, SharedSessionMention } from "./contract.ts";
import type { SharedRow } from "./repo.ts";
import styles from "./shared-pis.module.css";

type SessionRow = RailRow & { readonly kind: "workspace" };
type Made = { row: SessionRow; owner: string; mention: MentionPart };
const rows = new WeakMap<RemoteSession, Made>();
const made = new WeakMap<RailRow, Made>();

export function railRowOf({ row: session, pi, owner }: SharedRow, unnamed: string): RailRow {
  const known = rows.get(session);
  if (known?.owner === owner) return known.row;
  const workspace = session.session as WorkspaceId;
  const name = session.name || unnamed;
  const row: SessionRow = {
    kind: "workspace",
    workspace,
    workspaceKind: SessionWorkspace.name,
    name,
    path: [workspace],
    presence: { kind: "present", touchedAt: session.touchedAt, attention: session.attention, summary: null, marks: {} },
    access: undefined,
  };
  const one = { row, owner, mention: mentionPart(SharedSessionMention, { pi, session: session.session }, name) };
  rows.set(session, one);
  made.set(row, one);
  return row;
}

const Owner = ({ row }: { row: RailRow }) => <span className={styles.owner}>{made.get(row)?.owner}</span>;

function OwnedMark({ row }: { row: RailRow }) {
  const status = row.kind === "workspace" && row.presence.kind === "present" ? markOf(row.presence) : "idle";
  if (status === "idle") return null;
  return (
    <>
      <Owner row={row} />
      {status === "working" ? <WorkingMark working /> : <SessionMark status={status} />}
    </>
  );
}

function OwnedLine({ row }: { row: RailRow }) {
  return (
    <>
      <Owner row={row} />
      {row.kind === "workspace" && row.presence.kind === "present" && <TimeAgo at={row.presence.touchedAt} />}
    </>
  );
}

type Look = ReturnType<RailModel["look"]>;
export const OWNED: Partial<Look> = { mark: OwnedMark, line: OwnedLine };

const OFFERED: ReadonlySet<string> = new Set(["pi.coding.rename", "pi.coding.settings"]);
const NOT_HERE = { kind: "unavailable", why: undefined } as const;

export function sharedModel(model: RailModel, look?: Partial<Look>): RailModel {
  const menus: RailMenus = {
    ...model.menus,
    menu: (row, levels) => {
      const menu = model.menus.menu(row, { ...levels, parent: NOT_HERE });
      return menu.kind === "ready" ? { ...menu, items: menu.items.filter(({ id }) => OFFERED.has(id)), end: [] } : menu;
    },
  };
  return {
    ...model,
    press: (row, preHold) => {
      model.press(row, preHold);
      preHold(ThingsList, { workspace: row.workspace, kind: AgentKind.name, from: "" }, ["list"]);
    },
    menus,
    look: (row) => ({ ...model.look(row), lead: "none", ...look }),
    mentionOf: (row) => made.get(row)?.mention,
  };
}
