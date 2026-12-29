import { ThingsList, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MentionPart, mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { GroupIcon } from "@earendil-works/pi-roam/v1/web";
import type { RailMenus, RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf, SessionMark, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type RemoteSession, SharedSessionMention } from "./contract.ts";
import type { SharedRow } from "./repo.ts";
import styles from "./shared-pis.module.css";

// A session of another Pi as one of Pi's own rows, the way Pi's Pinned section shows sessions from elsewhere.

type SessionRow = RailRow & { readonly kind: "workspace" };
type Made = { row: SessionRow; owner: string; mention: MentionPart };
/** Each session's row while the list keeps the session's object, so that a row draws again only for its own change. */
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
/** Among your own sessions: always with the icon, as another Pi says the name, and an empty one must not pass for yours. */
export const OWNED: Partial<Look> = { lead: "icon", icon: { kind: "kind", component: GroupIcon }, mark: OwnedMark, line: OwnedLine };

/** What a menu here may offer: the rest works with this Pi's places and people, or takes the session away from its owner. */
const OFFERED: ReadonlySet<string> = new Set(["pi.coding.rename", "pi.coding.settings"]);
const NOT_HERE = { kind: "unavailable", why: undefined } as const;

/** Pi's model of the sidebar, for rows of `railRowOf`. */
export function sharedModel(model: RailModel, look: Partial<Look> = { lead: "none" }): RailModel {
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
      // Its screen finds its agent first and reads it only then. That way is long to another Pi, so find it now.
      preHold(ThingsList, { workspace: row.workspace, kind: AgentKind.name, from: "" }, ["list"]);
    },
    menus,
    look: (row) => ({ ...model.look(row), ...look }),
    mentionOf: (row) => made.get(row)?.mention,
  };
}
