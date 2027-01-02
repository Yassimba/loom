// One button for the pages of all plugins, next to Inbox and Settings. The plugins put their own buttons beside Search, which has no
// room for them, so `threads.css` hides those and this menu lists and presses them.

import { IconButton } from "@earendil-works/elanor-react";
import { createPortal, Menu, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AppsIcon } from "./apps-icons.tsx";
import { messages } from "./messages.ts";

type Entry = {
  readonly button: HTMLElement;
  readonly name: string;
  /** Such as how many beads need you. */
  readonly note: string;
  readonly icon: string;
  readonly here: boolean;
  readonly page: boolean;
};

const BUTTONS = ":scope > :is(a, button)[data-icon-start]:not([data-command-menu-button])";

function entryOf(button: HTMLElement): Entry {
  const words = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (words.nextNode()) if (words.currentNode instanceof Text && words.currentNode.data.trim() !== "") texts.push(words.currentNode);
  return {
    button,
    name: texts[0]?.data ?? button.title,
    note: texts[1]?.data ?? "",
    icon: button.querySelector("svg")?.outerHTML ?? "",
    here: button.getAttribute("aria-current") === "page",
    page: button instanceof HTMLAnchorElement || button.getAttribute("aria-haspopup") === "dialog",
  };
}

const same = (a: readonly Entry[], b: readonly Entry[]) =>
  a.length === b.length && a.every((entry, at) => (Object.keys(entry) as (keyof Entry)[]).every((key) => entry[key] === b[at]?.[key]));

/** Empty without Threads, where Pi's own sidebar has room for the buttons. */
function readEntries(rail: Element): readonly Entry[] {
  const line = rail.querySelector('[role="tablist"]') ? rail.querySelector("[data-coding-rail-actions]") : null;
  return [...(line?.querySelectorAll<HTMLElement>(BUTTONS) ?? [])].map(entryOf);
}

export function PagesMenu() {
  const anchor = useRef<HTMLSpanElement>(null);
  const narrow = useNarrowViewport();
  const [entries, setEntries] = useState<readonly Entry[]>([]);
  const [foot, setFoot] = useState<Element | null>(null);
  useEffect(() => {
    const rail = anchor.current?.closest("nav");
    if (!rail) return;
    const read = () => {
      const next = readEntries(rail);
      setEntries((last) => (same(last, next) ? last : next));
    };
    const observer = new MutationObserver(read);
    observer.observe(rail, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["aria-current"] });
    read();
    return () => observer.disconnect();
  }, []);
  // Runs on every render, because Pi may replace the foot.
  useLayoutEffect(() => {
    if (foot?.isConnected !== true) setFoot(document.querySelector("[data-coding-sidebar] [data-coding-rail-foot]"));
  });
  const button = entries.length === 0 ? null : <PagesButton entries={entries} />;
  return (
    <>
      <span hidden ref={anchor} />
      {/* A phone's foot is full, and its Search line has room. */}
      {narrow || foot === null ? button : createPortal(button, foot)}
    </>
  );
}

function PagesButton({ entries }: { readonly entries: readonly Entry[] }) {
  const { t } = useMessages(messages);
  const news = entries.filter(({ note }) => note !== "").map(({ name, note }) => `${name}: ${note}`);
  const label = [t("pages"), ...news].join(", ");
  const pages = entries.filter(({ page }) => page);
  const others = entries.filter(({ page }) => !page);
  return (
    <Menu.Root>
      <Menu.Trigger
        render={
          <IconButton
            aria-label={label}
            data-loom-pages={entries.some(({ here }) => here) ? "here" : ""}
            density="compact"
            hierarchy="tertiary"
            title={label}
          />
        }
      >
        <AppsIcon />
        {news.length > 0 ? <span aria-hidden data-loom-news="" /> : null}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" side="top" sideOffset={6}>
          <Menu.Popup>
            {pages.map(item)}
            {pages.length > 0 && others.length > 0 ? <Menu.Separator /> : null}
            {others.map(item)}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

const item = ({ button, name, note, icon, here }: Entry) => (
  <Menu.Item
    aria-current={here ? "page" : undefined}
    closeOnClick
    data-loom-page=""
    endAdornment={note === "" ? undefined : <span data-loom-note="">{note}</span>}
    // biome-ignore lint/security/noDangerouslySetInnerHtml: a copy of the icon that the plugin's own button shows on this page.
    icon={<span dangerouslySetInnerHTML={{ __html: icon }} />}
    key={name}
    onClick={() => button.click()}
  >
    {name}
  </Menu.Item>
);
