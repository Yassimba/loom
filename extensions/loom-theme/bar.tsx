// The title bar's frame: the sidebar's toggle at its start, and at its end the pinned apps and the right panel's
// toggle, where the account was (account.tsx puts that at the sidebar's foot).
//
// `Bar` replaces Pi's `TitleBarView` over the built-in one: it takes our two items out of the bar's row and draws
// them in the places Pi's model has at the bar's two ends (`home`, `account`), so they keep their place and never fold
// into ⋯. `RailToggle` is declared by a section of the rail, so it is there exactly while a desktop's sidebar is, and
// runs Coding's own sidebar command. It stands over the content area's left edge and travels with it: the toggle tells the
// stylesheet where that edge is (`--frame-content-start`, measured when the sidebar's size changes), and the
// stylesheet keeps it from going left of the bar's own start, where a host draws its controls (apps.module.css). `AppsBar` is mounted for the page's life (`pageHold`) and reaches the session's area
// through the page's store (area.tsx).

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem, type TitleBarViewProps, useSharedPhoneBar, useTitleRowRegion } from "@earendil-works/pi-roam/v1/web/chrome";
import type { SessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { commandsAt, runCommand, useDrawingApp } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useEffect, useState } from "react";
import { useFootAccount } from "./account.tsx";
import styles from "./apps.module.css";
import { type Area, edgeOf, type PinAt, panelDoes, panelPressed, partOfPane, pinDoes, pinPressed } from "./apps.ts";
import { PanelLeftIcon, PanelRightIcon } from "./apps-icons.tsx";
import { type AppRow, AppsPane, areas, openApp, useAreas, usePins, useRows } from "./area.tsx";
import type { AreasNow } from "./areas.ts";
import { ALONE, apartOf, CHAT } from "./merge.ts";

/** The sidebar toggle's id in the bar. */
export const RAIL_ITEM = "yassimba.loom-theme.sidebar";

/** The pins' and the right panel toggle's id in the bar. */
export const APPS_ITEM = "yassimba.loom-theme.apps";

/** Pi's title bar with our items at its ends (see the file's head). */
export function Bar(model: TitleBarViewProps) {
  const { BuiltIn } = model;
  const atFoot = useFootAccount();
  // In a phone bar shared with a host the ends are the host's and its menu's: our items stay in the row.
  const shared = useSharedPhoneBar();
  const rail = shared ? undefined : model.items.find((item) => item.id === RAIL_ITEM);
  const apps = shared ? undefined : model.items.find((item) => item.id === APPS_ITEM);
  return (
    <BuiltIn
      {...model}
      account={
        <>
          {atFoot && model.form !== "phone" ? null : model.account}
          {apps?.node}
        </>
      }
      home={
        <>
          {model.home}
          {rail === undefined ? null : <RailPlace node={rail.node} />}
        </>
      }
      items={model.items.filter((item) => item !== rail && item !== apps)}
    />
  );
}

/** The sidebar toggle's place at the bar's start: a region of a row the bar shares with the app. */
function RailPlace({ node }: { readonly node: ReactNode }) {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  useTitleRowRegion(place);
  return (
    <span className={styles.railPlace} data-frame-rail-place="" ref={setPlace}>
      {node}
    </span>
  );
}

/** Whether Coding's desktop sidebar is collapsed, as its element says. */
function useCollapsed(): boolean {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    const sidebar = document.querySelector("[data-coding-sidebar]");
    if (sidebar === null) return;
    const read = () => setCollapsed(sidebar.hasAttribute("data-collapsed"));
    read();
    const observer = new MutationObserver(read);
    observer.observe(sidebar, { attributes: true, attributeFilter: ["data-collapsed"] });
    return () => observer.disconnect();
  }, []);
  return collapsed;
}

/** Coding's own "Show sidebar" and "Hide sidebar": on a desktop, whichever applies is handled by its frame. */
const SIDEBAR_COMMANDS = ["pi.coding.show-sidebar", "pi.coding.hide-sidebar"];

/**
 * Expands or collapses Coding's sidebar: its own command, run as a key or the command menu runs it, so the bar's
 * button is an icon button like any other and not Elanor's sidebar trigger, which has a look of its own.
 */
function toggleSidebar(): void {
  const handled = commandsAt(document.querySelector("[data-coding-app]")).find((each) => SIDEBAR_COMMANDS.includes(each.command));
  if (handled !== undefined) runCommand(handled.command, () => handled.handler.run(undefined), undefined);
}

/** The property on the page's root that says where the content area starts (px from the window's left). */
const CONTENT_START = "--frame-content-start";

/**
 * While `on`, keeps `--frame-content-start` at the content area's left edge: measured when the sidebar's size changes
 * (each move of its splitter, a collapse, an expand), never on a timer. Taken back when it goes.
 */
function useContentStart(on: boolean): void {
  useEffect(() => {
    const sidebar = document.querySelector("[data-coding-sidebar]");
    const main = document.querySelector("[data-coding-app] > main");
    if (!on || sidebar === null || main === null) return;
    const { style } = document.documentElement;
    const measure = () => style.setProperty(CONTENT_START, edgeOf(main.getBoundingClientRect().left));
    measure();
    // The content area's right edge stays put, so its own size changes whenever its left edge moves.
    const observer = new ResizeObserver(measure);
    observer.observe(sidebar);
    observer.observe(main);
    return () => {
      observer.disconnect();
      style.removeProperty(CONTENT_START);
    };
  }, [on]);
}

/**
 * The sidebar's expand and collapse control, in the title bar. Declared from inside the desktop's sidebar; on a phone the
 * sidebar is a drawer, which Pi's own ☰ opens, so nothing.
 */
export function RailToggle() {
  const narrow = useNarrowViewport();
  const collapsed = useCollapsed();
  useContentStart(!narrow);
  if (narrow) return null;
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <TitleBarItem id={RAIL_ITEM}>
      <Tooltip.Root>
        <Tooltip.Trigger
          render={
            <IconButton
              aria-expanded={!collapsed}
              aria-label={label}
              data-frame-bar-button=""
              data-frame-sidebar-toggle=""
              density="compact"
              onClick={toggleSidebar}
            />
          }
        >
          <PanelLeftIcon />
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Positioner side="bottom">
            <Tooltip.Popup>{label}</Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      </Tooltip.Root>
    </TitleBarItem>
  );
}

/** A view of area `tabs` by the side entry it shows. */
function paneOf(tabs: SessionTabs, part: string) {
  return tabs.views.find((view) => partOfPane(view.pane) === part);
}

/** Where the area on the page stands for the right panel's toggle. */
function areaAt(now: AreasNow<SessionTabs>, narrow: boolean): Area {
  const { link } = now;
  if (link === undefined) return { phone: narrow, views: 0, beside: 0, hidden: false, chat: true };
  return {
    phone: narrow,
    views: link.tabs.views.filter((view) => view.kind !== "transcript").length,
    beside: link.beside.length,
    hidden: link.hidden,
    chat: link.tabs.shown === CHAT,
  };
}

/** A press of the right panel's toggle (apps.ts, `panelDoes`). */
function pressPanel(now: AreasNow<SessionTabs>, narrow: boolean): void {
  const { link } = now;
  if (link === undefined) {
    // An area nothing of ours is drawn in yet: its launcher, which links it.
    now.opener?.();
    return;
  }
  const { key, tabs, grid } = link;
  const views = tabs.views.filter((view) => view.kind !== "transcript");
  areas.want(key, null);
  switch (panelDoes(areaAt(now, narrow))) {
    case "launcher":
      tabs.open({ kind: "part", part: AppsPane.part });
      break;
    case "apart":
      grid?.arrange(apartOf(grid.tree));
      break;
    case "show":
      grid?.arrange([{ kind: "zoom", pane: null }]);
      break;
    case "hide": {
      // The launcher is only a way in: it closes. Every other view stays open, out of sight.
      const launcher = views.find((view) => partOfPane(view.pane) === AppsPane.part && link.beside.includes(view.pane));
      if (launcher !== undefined) tabs.close([launcher.pane]);
      if (link.beside.length === (launcher === undefined ? 0 : 1)) break;
      // Pi ends a zoom while the focus is in another group: with the chat focused, now; else once it is.
      if (tabs.shown === CHAT) grid?.arrange(ALONE);
      else {
        areas.want(key, Date.now());
        tabs.show(CHAT);
      }
      break;
    }
    case "chat":
      tabs.show(CHAT);
      break;
    case "last": {
      const last = views.at(-1);
      if (last !== undefined) tabs.show(last.pane);
      break;
    }
  }
}

/** Where pinned app `row` stands on the page. */
function pinAt(row: AppRow, now: AreasNow<SessionTabs>, drawing: string | undefined): PinAt {
  const pane = now.link === undefined ? undefined : paneOf(now.link.tabs, row.part);
  return {
    area: now.link !== undefined || now.opener !== undefined,
    shown: pane !== undefined && (now.link?.visible.includes(pane.pane) ?? false),
    whole: row.app?.whole !== undefined,
    inWhole: row.app?.whole !== undefined && row.app.whole.app === drawing,
  };
}

/** A press of pinned app `row`'s button (apps.ts, `pinDoes`). */
function pressPin(row: AppRow, now: AreasNow<SessionTabs>, drawing: string | undefined, narrow: boolean): void {
  const { link } = now;
  switch (pinDoes(pinAt(row, now, drawing))) {
    case "leave":
      row.app?.whole?.leave();
      break;
    case "whole":
      row.app?.whole?.open();
      break;
    case "close": {
      const pane = link === undefined ? undefined : paneOf(link.tabs, row.part);
      if (link !== undefined && pane !== undefined) link.tabs.close([pane.pane]);
      break;
    }
    case "open":
      if (link === undefined) {
        // With no part of ours in the area yet, its launcher: the app is a press away there.
        now.opener?.();
        break;
      }
      // Hidden views come back with it: Pi ends a zoom when the focus moves to another group.
      openApp(link.tabs, row.part, narrow);
      break;
    case "none":
      break;
  }
}

/** The pinned apps' buttons and the right panel's toggle (see the file's head); nothing where neither has a use. */
export function AppsBar() {
  const now = useAreas();
  const pins = usePins();
  const { apps, views } = useRows();
  const narrow = useNarrowViewport();
  const drawing = useDrawingApp();
  const rows = pins.flatMap((part) => {
    const row = apps.find((each) => each.part === part) ?? views.find((each) => each.part === part);
    return row === undefined || pinDoes(pinAt(row, now, drawing)) === "none" ? [] : [row];
  });
  const session = now.link !== undefined || now.opener !== undefined;
  if (rows.length === 0 && !session) return null;
  const at = areaAt(now, narrow);
  return (
    <TitleBarItem id={APPS_ITEM}>
      {rows.map((row) => (
        <BarButton
          data={{ "data-frame-pinned": row.part }}
          key={row.part}
          label={row.title}
          onClick={() => pressPin(row, now, drawing, narrow)}
          pressed={pinPressed(pinAt(row, now, drawing))}
        >
          <row.icon />
        </BarButton>
      ))}
      {session ? (
        <BarButton
          data={{ "data-frame-panel-toggle": "" }}
          label={panelPressed(at) ? "Hide the right panel" : "Show the right panel"}
          onClick={() => pressPanel(now, narrow)}
          pressed={panelPressed(at)}
        >
          <PanelRightIcon />
        </BarButton>
      ) : null}
    </TitleBarItem>
  );
}

function BarButton({
  label,
  pressed,
  onClick,
  data,
  children,
}: {
  readonly label: string;
  readonly pressed: boolean;
  readonly onClick: () => void;
  readonly data: Readonly<Record<`data-${string}`, string>>;
  readonly children: ReactNode;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={<IconButton aria-label={label} aria-pressed={pressed} data-frame-bar-button="" density="compact" onClick={onClick} {...data} />}>
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="bottom">
          <Tooltip.Popup>{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
