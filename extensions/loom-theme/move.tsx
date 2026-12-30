// A chat dropped on a project: Pi's own move, as the row menu's Move… makes it. It goes at once where the chat keeps all
// it has; where the move would take something from it (what its old place shares with it), a question says what first.

import type { Context, KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ConfirmSheet, useAction, useNames, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type MoveRead, useMove, useMoveRead } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect, useEffectEvent, useMemo, useState } from "react";

const INFO = ["info"] as const;

type Ends = {
  /** The chat is there. */
  readonly onMoved: () => void;
  /** Done, refused (`error`) or left. */
  readonly onEnd: (error?: string) => void;
};

/** Moves `chat` to `to` as it mounts (see the file's head). */
export function MoveChat({ chat, to, ...ends }: Ends & { readonly chat: WorkspaceId; readonly to: WorkspaceId }) {
  const hold = useWorkspace(chat, INFO);
  // The chat as it was dropped: its place changes with the move.
  const [from, setFrom] = useState<{
    readonly parent: WorkspaceId | null;
    readonly kind: KindName;
    readonly name: string;
  }>();
  if (from === undefined && hold.kind === "ready") setFrom(hold.held.data.info);
  const refused = from !== undefined ? undefined : hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? (hold.why ?? GONE) : undefined;
  // A pinned chat's row doesn't say where the chat is: it may be there already.
  const stays = from !== undefined && (from.parent === null || from.parent === to);
  const end = useEffectEvent(ends.onEnd);
  useEffect(() => {
    if (refused !== undefined || stays) end(refused);
  }, [refused, stays]);
  return from === undefined || from.parent === null || stays ? null : (
    <Moving {...ends} kind={from.kind} name={from.name} parent={from.parent} to={to} workspace={chat} />
  );
}

const GONE = "This chat is not available any more.";

type Ready = Extract<MoveRead, { readonly kind: "ready" }>;

function Moving({
  workspace,
  parent,
  kind,
  name,
  to,
  onMoved,
  onEnd,
}: Ends & {
  readonly workspace: WorkspaceId;
  readonly parent: WorkspaceId;
  readonly kind: KindName;
  readonly name: string;
  readonly to: WorkspaceId;
}) {
  const moving = useMemo(() => ({ moving: "workspace", parent, workspace, kind }) as const, [parent, workspace, kind]);
  const mover = useMove(moving);
  const action = useAction(mover.owner);
  const read = useMoveRead(moving, to);
  const [ready, setReady] = useState<Ready>();
  if (ready === undefined && read.kind === "ready") setReady(read);
  const refused = ready !== undefined ? undefined : read.kind === "failed" ? read.error : read.kind === "unavailable" ? (read.why ?? GONE) : undefined;

  const move = async (ctx: Context) => {
    await mover.move(to, ctx);
    onMoved();
    for (const offer of ready?.offers ?? []) if (offer.byDefault) await offer.run(ctx);
  };
  const start = useEffectEvent(async () => {
    const result = await action.run(move);
    onEnd(result.kind === "failed" ? result.error : undefined);
  });
  const end = useEffectEvent(onEnd);
  const free = ready?.takesNothing === true;
  useEffect(() => {
    if (free) void start();
  }, [free]);
  useEffect(() => {
    if (refused !== undefined) end(refused);
  }, [refused]);

  return ready === undefined || free ? null : <Question name={name} onClose={() => onEnd()} onConfirm={move} report={ready.report} to={to} />;
}

/** Asks before a move that takes something, saying what. */
function Question({
  name,
  to,
  report,
  onConfirm,
  onClose,
}: {
  readonly name: string;
  readonly to: WorkspaceId;
  readonly report: Ready["report"];
  readonly onConfirm: (ctx: Context) => Promise<void>;
  readonly onClose: () => void;
}) {
  const names = useNames();
  const there = useWorkspace(to, INFO);
  if (there.kind !== "ready") return null;
  const { kind, name: place } = there.held.data.info;
  return (
    <ConfirmSheet
      act="Move"
      danger={false}
      data={{ "data-frame-move": to }}
      onClose={onClose}
      onConfirm={onConfirm}
      text={losses(report).join(" ")}
      title={`Move ${name} to ${names.place(kind, place)}?`}
    />
  );
}

const LIST = new Intl.ListFormat("en");

/** What the move takes from the chat, in words. */
function losses({ things, unseenThings, parties, unseenParties, choices, groupUses }: Ready["report"]): string[] {
  const named = (names: readonly string[], unseen: number) => LIST.format(unseen === 0 ? names : [...names, `${unseen} you can't see`]);
  const lines: string[] = [];
  if (things.length + unseenThings > 0)
    lines.push(
      `It no longer gets ${named(
        things.map((thing) => thing.name),
        unseenThings,
      )}.`,
    );
  if (parties.length + unseenParties > 0)
    lines.push(
      `No longer shared with ${named(
        parties.map((party) => (party.unnamed ? "an agent" : party.name)),
        unseenParties,
      )}.`,
    );
  if (choices.length > 0) lines.push("What it uses from there, such as its model or machine, has to be chosen again.");
  if (groupUses.roles + groupUses.invites > 0) lines.push("Access given to groups of the old place ends.");
  return lines;
}
