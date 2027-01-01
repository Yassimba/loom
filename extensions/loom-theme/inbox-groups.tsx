// Folds Pinned in Projects, and splits the Inbox of Threads into "Needs you", "Done" and "Already read". Threads draws it as one list, so this adds a header
// for each group to that list, and `threads.css` puts every row below the header of its group.

import { Button } from "@earendil-works/elanor-react";
import { bool, map } from "@earendil-works/pi-roam/v1";
import { createPortal, KeyboardArrowDownIcon, plugin, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useState } from "react";
import { messages } from "./messages.ts";
import { OnlyProject } from "./rail-filter.tsx";

const web = plugin("yassimba.loom-theme");

/** The groups that the person folded, kept on this device. */
const Folded = web.pageSlot<Readonly<Record<string, boolean>>>("inbox-folded", {
  initial: {},
  stored: { version: 1, schema: map(bool()) },
});

const GROUPS = ["needs", "done", "read"] as const;
type Group = (typeof GROUPS)[number];
type Counts = Readonly<Record<Group, number>>;
type Inbox = { readonly list: HTMLElement; readonly counts: Counts; readonly more: boolean };

/** Threads tells a row's status only by the tone of its word. */
const TONES: Readonly<Record<string, Group>> = { warning: "needs", negative: "needs", positive: "done" };

const toneOf = (row: Element): Group => TONES[row.querySelector<HTMLElement>("[data-tone]")?.dataset["tone"] ?? ""] ?? "read";

/** The group that each row was last in. */
const lastGroup = new WeakMap<HTMLElement, Group>();

/** Opening a chat makes it read. It stays in its group until you leave it, or it would jump away under the pointer. */
function groupOf(row: HTMLElement): Group {
  const tone = toneOf(row);
  const group = tone === "read" && row.querySelector("[data-active]") ? (lastGroup.get(row) ?? tone) : tone;
  lastGroup.set(row, group);
  const item = row.parentElement;
  const kept = group === tone ? undefined : group;
  if (item && item.dataset["loomKeep"] !== kept) {
    if (kept === undefined) delete item.dataset["loomKeep"];
    else item.dataset["loomKeep"] = kept;
  }
  return group;
}

function readInbox(only: string): Inbox | undefined {
  const section = document.querySelector('[data-coding-rail] section[data-threads-group="inbox"]');
  const list = section?.querySelector("ul");
  if (!section || !list) return undefined;
  const counts = { needs: 0, done: 0, read: 0 };
  // The person-tags plugin puts the chats where someone tagged you above the groups.
  const tagged = document.documentElement.dataset["taggedSessions"]?.split(" ") ?? [];
  for (const row of list.querySelectorAll<HTMLElement>("[data-threads-row]")) {
    const group = groupOf(row);
    if (!tagged.includes(row.dataset["threadsRow"] ?? "") && isShown(row, only)) counts[group] += 1;
  }
  // Threads has its More button here while there are pages left to read.
  return { list, counts, more: section.querySelector(":scope > button") !== null };
}

const isShown = (row: Element, only: string) => only === "" || row.closest<HTMLElement>("[data-loom-in]")?.dataset["loomIn"] === only;

type Pins = { readonly label: HTMLElement; readonly count: string };

/** Pi draws the pins in Projects under a label that doesn't fold. */
function readPins(only: string): Pins | undefined {
  const label = document.querySelector<HTMLElement>("[data-coding-rail] [data-coding-pinned-label]");
  const items = label?.closest("[data-coding-pinned]")?.querySelectorAll("li") ?? [];
  if (!label) return undefined;
  const pins = [...items].filter((item) => item.matches("[data-coding-pinned-item]"));
  return { label, count: `${pins.filter((pin) => isShown(pin, only)).length}${pins.length < items.length ? "+" : ""}` };
}

const same = (a: Inbox | undefined, b: Inbox | undefined) =>
  a?.list === b?.list && a?.more === b?.more && GROUPS.every((group) => a?.counts[group] === b?.counts[group]);

/** Threads hides the name of a row's project and its status word here, so they become its tooltip. */
function nameRows(rail: Element): void {
  for (const row of rail.querySelectorAll<HTMLElement>("[data-threads-row]")) {
    const project = row.querySelector(":scope > div > span[title]:not([role])")?.textContent;
    const status = row.querySelector("[data-tone]")?.textContent;
    const title = [project, status].filter(Boolean).join(" · ");
    if (row.title !== title) row.title = title;
  }
}

export function InboxGroups() {
  const [inbox, setInbox] = useState<Inbox>();
  const [pins, setPins] = useState<Pins>();
  const [only] = usePageSlot(OnlyProject);
  useEffect(() => {
    const rail = document.querySelector("[data-coding-rail]");
    if (rail === null) return;
    const read = () => {
      const next = readInbox(only);
      const pinned = readPins(only);
      setPins((last) => (last?.label === pinned?.label && last?.count === pinned?.count ? last : pinned));
      setInbox((last) => (same(last, next) ? last : next));
      nameRows(rail);
    };
    const observer = new MutationObserver(read);
    observer.observe(rail, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-tone", "data-loom-in", "data-active"] });
    observer.observe(document.documentElement, { attributeFilter: ["data-tagged-sessions"] });
    read();
    return () => observer.disconnect();
  }, [only]);
  return (
    <>
      {inbox === undefined ? null : <Heads {...inbox} />}
      {pins === undefined ? null : <PinsFold {...pins} />}
    </>
  );
}

function Heads({ list, counts, more }: Inbox) {
  const { t } = useMessages(messages);
  const [folded, setFolded] = usePageSlot(Folded);
  const closed = GROUPS.filter((group) => folded[group] === true).join(" ");
  useLayoutEffect(() => {
    list.dataset["loomFolded"] = closed;
    return () => {
      delete list.dataset["loomFolded"];
    };
  }, [list, closed]);
  return createPortal(
    GROUPS.filter((group) => counts[group] > 0).map((group) => (
      <li data-loom-group={group} key={group}>
        <Button aria-expanded={folded[group] !== true} hierarchy="tertiary" onClick={() => setFolded({ ...folded, [group]: folded[group] !== true })}>
          <span>{t(group)}</span>
          <span>{more ? `${counts[group]}+` : counts[group]}</span>
          <span aria-hidden>
            <KeyboardArrowDownIcon />
          </span>
        </Button>
      </li>
    )),
    list,
  );
}

function PinsFold({ label, count }: Pins) {
  const { t } = useMessages(messages);
  const [folded, setFolded] = usePageSlot(Folded);
  const closed = folded["pinned"] === true;
  return createPortal(
    <Button aria-expanded={!closed} aria-label={t("pinned")} data-loom-pins="" hierarchy="tertiary" onClick={() => setFolded({ ...folded, pinned: !closed })}>
      <span>{count}</span>
      <span aria-hidden>
        <KeyboardArrowDownIcon />
      </span>
    </Button>,
    label,
  );
}
