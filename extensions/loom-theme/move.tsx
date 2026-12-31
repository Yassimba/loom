// Moves a chat dropped on a project, as Move… in the row's menu does. Asks first if the chat would lose something.

import type { Context, KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ConfirmSheet, useAction, useNames, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type MoveRead, useMove, useMoveRead } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect, useEffectEvent, useMemo, useState } from "react";

const INFO = ["info"] as const;

type Ends = {
  readonly onMoved: () => void;
  /** Moved, failed (`error`) or cancelled. */
  readonly onEnd: (error?: string) => void;
};

export function MoveChat({ chat, to, ...ends }: Ends & { readonly chat: WorkspaceId; readonly to: WorkspaceId }) {
  const hold = useWorkspace(chat, INFO);
  // Keep the first value, because the move changes the place.
  const [from, setFrom] = useState<{
    readonly parent: WorkspaceId | null;
    readonly kind: KindName;
    readonly name: string;
  }>();
  if (from === undefined && hold.kind === "ready") setFrom(hold.held.data.info);
  const refused = from !== undefined ? undefined : hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? (hold.why ?? GONE) : undefined;
  // A pinned row doesn't say where the chat is, so it may be there already.
  const stays = from !== undefined && (from.parent === null || from.parent === to);
  const end = useEffectEvent(ends.onEnd);
  useEffect(() => {
    if (refused !== undefined || stays) end(refused);
  }, [refused, stays]);
  return from === undefined || from.parent === null || stays ? null : (
    <Moving {...ends} kind={from.kind} name={from.name} parent={from.parent} to={to} workspace={chat} />
  );
}

const GONE = "This chat is no longer available.";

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

function losses({ things, unseenThings, parties, unseenParties, choices, groupUses }: Ready["report"]): string[] {
  const named = (names: readonly string[], unseen: number) => LIST.format(unseen === 0 ? names : [...names, `${unseen} you can't see`]);
  const lines: string[] = [];
  if (things.length + unseenThings > 0)
    lines.push(
      `It loses access to ${named(
        things.map((thing) => thing.name),
        unseenThings,
      )}.`,
    );
  if (parties.length + unseenParties > 0)
    lines.push(
      `It is no longer shared with ${named(
        parties.map((party) => (party.unnamed ? "an agent" : party.name)),
        unseenParties,
      )}.`,
    );
  if (choices.length > 0) lines.push("You need to choose some settings again, such as its model or machine.");
  if (groupUses.roles + groupUses.invites > 0) lines.push("Groups from the old place lose access.");
  return lines;
}
