// The ways to a whiteboard: a button in the top bar of every session, a key, Cmd+K, and a list in the sidebar.
import { Button, SideNavigation } from "@earendil-works/elanor-react";
import { type FacetSelf, idOf, mayMake, PI_WORKSPACE, type SelectionRow, type SessionId, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  AddIcon,
  type Command,
  command,
  DrawIcon,
  ErrorLine,
  type PagedHold,
  Popover,
  pageHold,
  plugin,
  useAction,
  useCommand,
  useCommandKeys,
  useKeyMatch,
  useLinks,
  useMakeIn,
  useMe,
  useMessages,
  usePageSlot,
  usePopup,
  useSelection,
  useTargetNames,
  useThing,
  useThings,
  useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { CodingRailSections, type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { SessionParts, type SideCommandsProps, sidePart, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useEffect, useMemo } from "react";
import { GraphLink } from "./agent-graph/agent-graph.tsx";
import { type BoardId, BoardKind, RecentBoards } from "./contract.ts";
import { LastBoard } from "./last-board.ts";
import { messages } from "./messages.ts";
import styles from "./open-board.module.css";
import { whiteboard } from "./plugin.ts";

const searchTerms = [messages.message("miro"), messages.message("sketch"), messages.message("notes")];
const OpenBoard: Command = {
  id: whiteboard.id("open"),
  title: messages.message("open"),
  searchTerms,
  priority: 1,
  icon: DrawIcon,
  keys: ["mod+shift+b"],
};
const NewBoard: Command = { id: whiteboard.id("new"), title: messages.message("new"), searchTerms, icon: DrawIcon };

const web = plugin(whiteboard.name);

export function openingBoards(self: FacetSelf): void {
  command(self, OpenBoard);
  command(self, NewBoard);
  pageHold(self, NewBoardCommand);
  // Pi's own page has no place for a plugin's button in a session. A side view's commands are mounted there, so the
  // button comes from them; the view itself is never opened.
  self.contribute(SessionParts, [
    sidePart({
      token: web.sidePart<undefined>("opener"),
      title: messages.message("kind"),
      icon: DrawIcon,
      opens: "open",
      component: () => null,
      commands: BoardButton,
    }),
  ]);
  // In the header, so that it shows above the Threads plugin's tabs as well as above Pi's own projects.
  self.contribute(CodingRailSections, [
    { slot: "header", part: whiteboard.id("agent-graph"), order: 5, component: GraphLink },
    { slot: "header", part: whiteboard.id("boards"), order: 20, component: Boards },
  ]);
}

const FROM_HERE = { from: "here", kind: BoardKind } as const;
const SESSION = ["info", "makes"] as const;
const INFO = ["info"] as const;
const MAKES = ["makes"] as const;
const HERE = ["here"] as const;

/** Opens the session's whiteboard beside the chat, making it the first time; pressed again, closes it. */
function BoardButton({ session }: SideCommandsProps<undefined>) {
  const { t } = useMessages(messages);
  const side = useSessionSide();
  const keys = useCommandKeys(OpenBoard);
  const makeIn = useMakeIn();
  const action = useAction();
  const [last] = usePageSlot(LastBoard, session);
  const place = useWorkspace(session, SESSION);
  const listed = useThings(session, FROM_HERE);
  const boards = listed.kind === "ready" ? listed.rows.flatMap((row) => idOf(BoardKind, row) ?? []) : undefined;
  const board = boards?.find((id) => id === last) ?? boards?.[0];
  const name = place.kind === "ready" ? place.held.data.info.name : undefined;
  const makes = place.kind === "ready" && mayMake(place.held.data.makes, BoardKind);
  const offered = side !== undefined && boards !== undefined && (board !== undefined || makes);

  const press = () => {
    if (action.pending) return;
    if (board !== undefined) {
      if (!closed(board)) side?.open(board);
      return;
    }
    void action
      .run((ctx) => makeIn(session, BoardKind, { name: name || t("kind"), input: {} }, ctx))
      .then((made) => {
        if (made.kind === "done") side?.open(made.value.thing);
      });
  };
  useCommand(OpenBoard, offered ? press : undefined);
  useKeyInMessage();
  if (!offered) return null;
  const hint = action.error ?? t("openHint", keys ?? "").trim();
  return (
    <TitleBarItem id={whiteboard.id("open")}>
      <span className={styles.button}>
        <Button density="compact" hierarchy="tertiary" iconStart={<DrawIcon />} onClick={press} pending={action.pending} title={hint}>
          {t("kind")}
        </Button>
        {board !== undefined && <Others session={session} board={board} />}
      </span>
    </TitleBarItem>
  );
}

/** Pi's message box drops Cmd+B, also with Shift: the board's key goes to Pi before the box has it. */
function useKeyInMessage() {
  const matches = useKeyMatch(OpenBoard);
  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      if (!(event.target instanceof HTMLElement && event.target.isContentEditable) || !matches(event)) return;
      event.preventDefault();
      event.stopPropagation();
      // Pi listens on the window, and this listener leaves a press there alone.
      window.dispatchEvent(new KeyboardEvent("keydown", event));
    };
    window.addEventListener("keydown", pressed, true);
    return () => window.removeEventListener("keydown", pressed, true);
  }, [matches]);
}

/** Closes the pane that shows `board`, as its × does; `false` when none shows it. Pi gives plugins no call for this. */
function closed(board: BoardId): boolean {
  const shown = document.querySelector(`[data-whiteboard="${CSS.escape(board)}"]`);
  const close = document.querySelector<HTMLElement>(`[data-pane-close="${CSS.escape(`thing:${board}`)}"]`);
  if (!shown?.getClientRects().length || !close) return false;
  close.click();
  return true;
}

/** A dot while someone else has the board open. */
function Others({ session, board }: { readonly session: SessionId; readonly board: BoardId }) {
  const { t } = useMessages(messages);
  const me = useMe();
  const held = useThing(BoardKind, session, board, HERE);
  if (held.kind !== "ready" || me?.kind !== "person") return null;
  const others = new Set(held.held.data.here.flatMap(({ by }) => (by.kind === "person" && by.person !== me.person ? [by.person] : [])));
  return others.size === 0 ? null : <span className={styles.dot} role="img" aria-label={t("othersHere", others.size)} title={t("othersHere", others.size)} />;
}

/** Makes a whiteboard with a chat of its own, in the project shown, and opens both. */
function useNewBoard() {
  const { t } = useMessages(messages);
  const route = useRoute();
  const links = useLinks();
  const makeIn = useMakeIn();
  const action = useAction();
  const shown = useWorkspace(route.kind === "target" || route.kind === "at" ? route.target.workspace : PI_WORKSPACE, INFO);
  const info = shown.kind === "ready" ? shown.held.data.info : undefined;
  const parent = info?.kind === SessionWorkspace.name ? (info.parent ?? undefined) : info?.workspace;
  const project = useWorkspace(parent, MAKES);
  const place = project.kind === "ready" ? project.held : undefined;
  const make = place && mayMake(place.data.makes, SessionWorkspace) ? place.can.make : undefined;
  const run =
    make &&
    (() =>
      void action
        .run(async (ctx) => {
          const { workspace } = await make.makeWorkspace({ kind: SessionWorkspace.name, name: t("kind"), input: { nameFromFirstMessage: true } }, ctx);
          const { thing } = await makeIn(workspace, BoardKind, { name: t("kind"), input: {} }, ctx);
          return { workspace, thing };
        })
        .then((made) => {
          if (made.kind !== "done") return;
          const { workspace, thing } = made.value;
          links.open({ kind: "workspace", workspace }, { kind: "app", app: CodingApp, piece: ["~thing", thing] });
        }));
  return { run, action };
}

function NewBoardCommand() {
  const { run } = useNewBoard();
  useCommand(NewBoard, run);
  return null;
}

/** The boards of every session, the last one worked on first, one press away: a list here would push the sessions down. */
function Boards({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
  const { t } = useMessages(messages);
  const popup = usePopup();
  const boards = useSelection(RecentBoards, { workspace: root, screen: whiteboard.id("rail") });
  const { run, action } = useNewBoard();
  if (boards.kind === "loading" || boards.kind === "unavailable") return null;
  return (
    <Popover.Root popup={popup}>
      <Popover.Trigger
        render={
          <Button className={styles.opener} hierarchy="tertiary" iconStart={<DrawIcon />} title={t("boards")}>
            {t("boards")}
          </Button>
        }
      />
      <Popover.Portal>
        <Popover.Positioner align="start" sideOffset={6}>
          <Popover.Popup aria-label={t("boards")} className={styles.popup} data-whiteboards="">
            {boards.kind === "failed" ? <ErrorLine text={boards.error} /> : <List boards={boards} model={model} onOpen={() => popup.onOpenChange(false)} />}
            {run && (
              <Button
                className={styles.new}
                hierarchy="tertiary"
                iconStart={<AddIcon />}
                onClick={() => {
                  popup.onOpenChange(false);
                  run();
                }}
                pending={action.pending}
              >
                {t("new")}
              </Button>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function List({
  boards,
  model,
  onOpen,
}: {
  readonly boards: Extract<PagedHold<SelectionRow<ThingId>>, { kind: "ready" }>;
  readonly model: RailModel;
  readonly onOpen: () => void;
}) {
  const { t } = useMessages(messages);
  const more = useAction();
  const { rows } = boards;
  const names = useTargetNames({ workspaces: rows.map(({ parent }) => parent) });
  if (rows.length === 0) return <p className={styles.empty}>{t("none")}</p>;
  return (
    <SideNavigation.Root
      aria-label={t("boards")}
      // A press on a row follows its link; its menu's items are drawn elsewhere.
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a[href]")) onOpen();
      }}
    >
      <SideNavigation.List className={styles.list}>
        {rows.map((row) => (
          <BoardRow key={row.row} row={row} model={model} session={names.workspaces.get(row.parent)?.name} />
        ))}
      </SideNavigation.List>
      {boards.moreAfter && (
        <Button className={styles.new} hierarchy="tertiary" onClick={() => void more.run((ctx) => boards.more(ctx))} pending={more.pending}>
          {t("more")}
        </Button>
      )}
      <ErrorLine text={more.error} />
    </SideNavigation.Root>
  );
}

/** A row as Pi's own sidebar draws a thing, with its menu; the name of its session beside it where that says more. */
const BoardRow = memo(function BoardRow({
  row,
  model,
  session,
}: {
  readonly row: SelectionRow<ThingId>;
  readonly model: RailModel;
  readonly session: string | undefined;
}) {
  const railRow = useMemo<RailRow>(
    () => ({
      kind: "thing",
      workspace: row.parent,
      thing: row.row,
      thingKind: row.kind,
      name: row.name,
      ...(session && session !== row.name ? { kindTitle: session } : {}),
      from: null,
      letIn: true,
      shares: false,
      places: false,
      fixed: false,
      kept: false,
      hidden: false,
      path: [row.parent],
      inSession: true,
    }),
    [row, session],
  );
  return (
    <SideNavigation.Item data-whiteboard-row={row.row}>
      <RailRowView model={model} row={railRow} />
    </SideNavigation.Item>
  );
});
