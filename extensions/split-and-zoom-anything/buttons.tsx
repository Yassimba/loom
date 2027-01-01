import { IconButton, type IconButtonProps } from "@earendil-works/elanor-react";
import {
  ChatBubbleIcon,
  type Command,
  DockToRightIcon,
  Menu,
  OpenInFullIcon,
  useCommand,
  useCommandKeys,
  useKindIcon,
  useMessages,
  usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { commandsAt, runCommand } from "@earendil-works/pi-roam/v1/web/kit";
import { groupsOf, type PaneId, type PaneTabBarProps, zoomedGroup } from "@earendil-works/pi-roam/v1/web/layout";
import { type ComponentType, type MouseEvent, type RefObject, useEffect, useRef, useState } from "react";
import { usePaneGrid } from "../loom-theme/pane-grid.tsx";
import { messages } from "./messages.ts";
import { type Direction, usePutNextView } from "./next-view.ts";
import { split } from "./plugin.ts";

// Pi doesn't export its pane commands, but the id is enough to find them.
const Zoom = { id: "pi.layout.zoom" } as Command;
const Split = { right: { id: "pi.layout.split-right" } as Command, below: { id: "pi.layout.split-down" } as Command };

export function withButtons(BuiltIn: ComponentType<PaneTabBarProps>): ComponentType<PaneTabBarProps> {
  return function TabBar(props) {
    return (
      <BuiltIn
        {...props}
        end={
          <>
            {props.end}
            <PaneButtons {...props} />
          </>
        }
      />
    );
  };
}

function PaneButtons({ tabs, focused, actions }: PaneTabBarProps) {
  const { t } = useMessages(messages);
  const root = useRef<HTMLSpanElement>(null);
  const shown = tabs.find((tab) => tab.active)?.pane;
  const session = useSessionTabs();
  const isView = (pane: PaneId) => session?.views.some((view) => view.pane === pane) === true;
  // A layout inside a view gets the same session, but its panes are not the session's.
  const own = shown !== undefined && isView(shown) ? session : undefined;
  const putNext = usePutNextView(own && shown, focused);
  const tree = usePaneGrid()?.drawnTree;
  const zoomed = tree !== undefined && shown !== undefined && zoomedGroup(tree)?.tabs.includes(shown) === true;
  // Pi keeps the panes of a plugin that is off, but doesn't draw them.
  const behind = zoomed ? groupsOf(tree).filter((group) => own === undefined || group.tabs.some(isView)).length - 1 : 0;
  useAnimationsOnceSettled(root);
  // Pi's commands act on the focused pane, so focus this one first.
  const [next, setNext] = useState<{ readonly act: () => void }>();
  const inPane = (act: () => void) => {
    if (!focused && shown) actions.show(shown);
    setNext({ act });
  };
  useEffect(() => {
    if (!next || !focused) return;
    setNext(undefined);
    next.act();
  }, [next, focused]);
  const run = (id: string) =>
    inPane(() => {
      const found = commandsAt(root.current).find(({ command }) => command === id);
      if (found) runCommand(id, () => found.handler.run(undefined), undefined);
    });
  const splits = { focused, session: own, alone: tabs.length === 1, putNext, run };
  return (
    <span ref={root} data-pane-buttons="">
      {!zoomed && <SplitButton direction="right" {...splits} />}
      {!zoomed && <SplitButton direction="below" {...splits} />}
      <PaneButton command={Zoom} label={zoomed ? t("leaveZoom", behind) : t("zoom")} aria-pressed={zoomed} onClick={() => run(Zoom.id)}>
        <OpenInFullIcon />
      </PaneButton>
    </span>
  );
}

function useAnimationsOnceSettled(inLayout: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const layout = inLayout.current?.closest("[data-pane-layout]");
    const timer = setTimeout(() => layout?.setAttribute("data-settled", ""), 300);
    return () => clearTimeout(timer);
  }, [inLayout]);
}

const keepFocusInMessage = (event: MouseEvent) => event.preventDefault();

function PaneButton({ command, label, ...props }: IconButtonProps & { readonly command: Command; readonly label: string }) {
  const keys = useCommandKeys(command);
  return <IconButton hierarchy="tertiary" aria-label={label} title={keys ? `${label}  ${keys}` : label} onMouseDown={keepFocusInMessage} {...props} />;
}

type SplitProps = {
  readonly direction: Direction;
  readonly focused: boolean;
  readonly alone: boolean;
  readonly session: Session | undefined;
  readonly putNext: (direction: Direction) => void;
  readonly run: (id: string) => void;
};

/** Pi can't split a pane with one tab, so then this asks what to open. */
function SplitButton({ direction, focused, alone, session, putNext, run }: SplitProps) {
  const { t } = useMessages(messages);
  const popup = usePopup();
  const command = Split[direction];
  const asks = alone && session !== undefined;
  useCommand(command, asks && focused ? () => popup.onOpenChange(true) : undefined);
  const trigger = useRef<HTMLButtonElement>(null);
  const button = <PaneButton command={command} label={t(direction)} data-split={direction} ref={trigger} />;
  const icon = <DockToRightIcon />;
  if (!asks) {
    return alone ? null : (
      <PaneButton command={command} label={t(direction)} data-split={direction} onClick={() => run(command.id)}>
        {icon}
      </PaneButton>
    );
  }
  return (
    <Menu.Root popup={popup}>
      <Menu.Trigger render={button}>{icon}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" anchor={() => menuAnchor(trigger.current)} sideOffset={4}>
          <Menu.Popup>
            <Menu.Item icon={<ChatBubbleIcon />} onClick={() => run(split.id(`split-${direction}`))}>
              {t("chat")}
            </Menu.Item>
            <Views
              session={session}
              open={(pick) => {
                putNext(direction);
                session.open(pick);
              }}
            />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

const menuAnchor = (button: HTMLElement | null) =>
  button?.checkVisibility() === false ? { getBoundingClientRect: () => topRight(button.closest("[data-pane-group]")) } : button;

function topRight(pane: Element | null): DOMRect {
  const { right = innerWidth, top = 0 } = pane?.getBoundingClientRect() ?? {};
  return new DOMRect(right - 8, top + 8, 0, 0);
}

type Session = NonNullable<ReturnType<typeof useSessionTabs>>;

function Views({ session, open }: { readonly session: Session; readonly open: (pick: Parameters<Session["open"]>[0]) => void }) {
  const iconOf = useKindIcon();
  const things = session.things.kind === "ready" ? session.things.rows : [];
  return (
    <>
      {session.entries
        .filter(({ part }) => !part.startsWith("yassimba.split-chat."))
        .map(({ part, title, icon: Icon }) => (
          <Menu.Item key={part} icon={<Icon />} onClick={() => open({ kind: "part", part })}>
            {title}
          </Menu.Item>
        ))}
      {things.map(({ thing, name, kind }) => {
        const Icon = iconOf(kind);
        return (
          <Menu.Item key={thing} icon={<Icon />} onClick={() => open({ kind: "thing", thing })}>
            {name}
          </Menu.Item>
        );
      })}
    </>
  );
}
