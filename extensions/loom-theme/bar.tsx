// The title bar: the sidebar's button and the way back to the chat at its start, the pinned apps and the right panel's button at its end.

import { ButtonLink, IconButton, Tooltip } from "@earendil-works/elanor-react";
import { useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem, type TitleBarViewProps, usePhoneNavigation, useSharedPhoneBar, useTitleRowRegion } from "@earendil-works/pi-roam/v1/web/chrome";
import type { SessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { commandsAt, runCommand, useDrawingApp } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useFootAccount } from "./account.tsx";
import styles from "./apps.module.css";
import { type Area, edgeOf, type PinAt, panelDoes, panelPressed, partOfPane, pinDoes, pinPressed } from "./apps.ts";
import { BackIcon, PanelLeftIcon, PanelRightIcon } from "./apps-icons.tsx";
import { type AppRow, AppsPane, areas, openApp, useAreas, usePins, useRows } from "./area.tsx";
import type { AreasNow } from "./areas.ts";
import { useWayBack } from "./back.ts";
import { ALONE, apartOf, CHAT } from "./merge.ts";

export const RAIL_ITEM = "yassimba.loom-theme.sidebar";

export const BACK_ITEM = "yassimba.loom-theme.back";

export const APPS_ITEM = "yassimba.loom-theme.apps";

/** Draws our items at the bar's two ends, so that they never fold into the ⋯ menu. */
export function Bar(model: TitleBarViewProps) {
  const { BuiltIn } = model;
  const atFoot = useFootAccount();
  // In a phone bar shared with a host, the ends belong to the host, so our items stay in the row.
  const shared = useSharedPhoneBar();
  const rail = shared ? undefined : model.items.find((item) => item.id === RAIL_ITEM);
  // On a phone it stays in the row too, after ☰.
  const back = model.form === "phone" ? undefined : model.items.find((item) => item.id === BACK_ITEM);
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
          {rail === undefined && back === undefined ? null : (
            <RailPlace>
              {rail?.node}
              {back?.node}
            </RailPlace>
          )}
        </>
      }
      items={model.items.filter((item) => item !== rail && item !== back && item !== apps)}
    />
  );
}

/** Registers its element as a region of the title row, which the bar can share with the app. */
function RailPlace({ children }: { readonly children: ReactNode }) {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  useTitleRowRegion(place);
  return (
    <span className={styles.railPlace} data-frame-rail-place="" ref={setPlace}>
      {children}
    </span>
  );
}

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

/** On a desktop, only the one that applies has a handler. */
const SIDEBAR_COMMANDS = ["pi.coding.show-sidebar", "pi.coding.hide-sidebar"];

/** Runs Pi's own command, because Elanor's sidebar button looks different from our other buttons. */
export function toggleSidebar(): void {
  const handled = commandsAt(document.querySelector("[data-coding-app]")).find((each) => SIDEBAR_COMMANDS.includes(each.command));
  if (handled !== undefined) runCommand(handled.command, () => handled.handler.run(undefined), undefined);
}

const CONTENT_START = "--frame-content-start";

/** Keeps the content area's left edge in a CSS variable, so `apps.module.css` can place the sidebar's button above it. */
function useContentStart(on: boolean): void {
  useEffect(() => {
    const sidebar = document.querySelector("[data-coding-sidebar]");
    const main = document.querySelector("[data-coding-app] > main");
    if (!on || sidebar === null || main === null) return;
    const { style } = document.documentElement;
    const measure = () => style.setProperty(CONTENT_START, edgeOf(main.getBoundingClientRect().left));
    measure();
    // The right edge never moves, so any move of the left edge changes the size.
    const observer = new ResizeObserver(measure);
    observer.observe(sidebar);
    observer.observe(main);
    return () => {
      observer.disconnect();
      style.removeProperty(CONTENT_START);
    };
  }, [on]);
}

/** Draws nothing on a phone, where Pi's ☰ opens the sidebar. */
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

export function BackToChat() {
  const back = useWayBack();
  const shared = useSharedPhoneBar();
  if (back === undefined) return null;
  // The host's bar has one slot at its left. In the coding app, the sidebar's button is there.
  if (shared && !back.inCoding) return <HostSlot href={back.href} label={back.label} />;
  return (
    <TitleBarItem id={BACK_ITEM}>
      <BackButton href={back.href} label={back.label} />
    </TitleBarItem>
  );
}

type BackProps = { readonly href: string; readonly label: string };

function HostSlot({ href, label }: BackProps) {
  // Kept while nothing changes, because the bar draws again for each new element.
  const rail = useMemo(() => <BackButton href={href} label={label} />, [href, label]);
  usePhoneNavigation({ rail, row: null, notice: undefined });
  return null;
}

function BackButton({ href, label }: BackProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          // A link, because Pi then opens it in place also inside Radius, whose address its links start with.
          <ButtonLink aria-label={label} data-frame-back="" data-frame-bar-button="" density="compact" hierarchy="tertiary" href={href} />
        }
      >
        <BackIcon />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="bottom">
          <Tooltip.Popup data-frame-tip="">{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

function paneOf(tabs: SessionTabs, part: string) {
  return tabs.views.find((view) => partOfPane(view.pane) === part);
}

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

function pressPanel(now: AreasNow<SessionTabs>, narrow: boolean): void {
  const { link } = now;
  if (link === undefined) {
    // Nothing has linked this area yet. Its launcher does so when it opens.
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
      // Close the launcher, but only hide the other views.
      const launcher = views.find((view) => partOfPane(view.pane) === AppsPane.part && link.beside.includes(view.pane));
      if (launcher !== undefined) tabs.close([launcher.pane]);
      if (link.beside.length === (launcher === undefined ? 0 : 1)) break;
      // Pi ends a zoom while another group has the focus, so focus the chat first.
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

function pinAt(row: AppRow, now: AreasNow<SessionTabs>, drawing: string | undefined): PinAt {
  const pane = now.link === undefined ? undefined : paneOf(now.link.tabs, row.part);
  return {
    area: now.link !== undefined || now.opener !== undefined,
    shown: pane !== undefined && (now.link?.visible.includes(pane.pane) ?? false),
    whole: row.app?.whole !== undefined,
    inWhole: row.app?.whole !== undefined && row.app.whole.app === drawing,
  };
}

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
        // Nothing has linked this area yet, so open the launcher. It lists the app.
        now.opener?.();
        break;
      }
      // This also shows hidden views, because Pi ends a zoom when the focus moves to another group.
      openApp(link.tabs, row.part, narrow);
      break;
    case "none":
      break;
  }
}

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
          <Tooltip.Popup data-frame-tip="">{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
