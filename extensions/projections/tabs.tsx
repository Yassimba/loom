// Several drawings in one place, a tab each. A tab says how much its drawing changed.
import { Tabs } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { Drawing, Waiting } from "./drawing.tsx";
import { messages } from "./messages.ts";
import type { Changes } from "./own.ts";
import styles from "./projections.module.css";
import { labelsOf } from "./src/labels.ts";
import { useHelper } from "./use-ask.ts";

/** Comparisons that run at the same time. Each mostly waits for git, so more of them take hardly longer. */
const AT_ONCE = 8;
/** Drawings that are loaded, also before someone opens them, so that a click on a tab is instant. */
const LOADED = 5;

type Props = {
  readonly session: SessionId;
  readonly conversation: ConversationKey;
  readonly drawings: readonly { readonly id: string; readonly title: string }[];
  readonly before?: string | undefined;
  readonly after?: string | undefined;
  /** Without one, the first drawing that changed is open. */
  readonly picked: string | undefined;
  readonly onPick: (id: string) => void;
  /** What stands at the start of the open drawing's own bar. */
  readonly head: (id: string) => ReactNode;
  /** One more tab, after the drawings. */
  readonly last?: { readonly id: string; readonly label: string; readonly content: ReactNode } | undefined;
};

/** Give it another `key` for another comparison. */
export function DrawingTabs({ session, conversation, drawings, before, after, picked, onPick, head, last }: Props) {
  const { t } = useMessages(messages);
  const { changes, set } = useChanges({ session, conversation, drawings, before, after });
  const [loaded, setLoaded] = useState<readonly string[]>([]);
  const [ready, setReady] = useState<readonly string[]>([]);
  const [withDetails, setWithDetails] = useState<Readonly<Record<string, boolean>>>({});
  const strip = useRef<HTMLDivElement>(null);
  const labels = labelsOf(drawings);
  const isDrawing = (id: string | undefined) => drawings.some((each) => each.id === id);
  const asked = isDrawing(picked) || (last && picked === last.id) ? picked : undefined;
  const current = asked ?? loaded[0] ?? (before ? firstChanged(drawings, changes) : drawings[0]?.id);
  if (current !== undefined && isDrawing(current) && !loaded.includes(current)) setLoaded([...loaded, current].slice(-LOADED));

  // One by one, after the open one. A phone has less memory to spare.
  const canLoad = loaded.length > 0 && loaded.length < LOADED && loaded.every((id) => ready.includes(id));
  const next = canLoad ? drawings.find(({ id }) => !loaded.includes(id) && (!before || hasChanged(changes[id])))?.id : undefined;
  useEffect(() => {
    if (next !== undefined && !matchMedia("(pointer: coarse)").matches) setLoaded((all) => (all.includes(next) ? all : [...all, next]));
  }, [next]);

  useEffect(() => {
    const row = strip.current;
    const tab = row?.querySelector<HTMLElement>("[data-active]");
    if (!row || !tab) return;
    const [start, end] = [tab.offsetLeft, tab.offsetLeft + tab.offsetWidth];
    if (start < row.scrollLeft) row.scrollLeft = start;
    else if (end > row.scrollLeft + row.clientWidth) row.scrollLeft = end - row.clientWidth;
  }, [current]);

  return (
    <Tabs.Root
      className={styles.tabbed}
      data-open={(current !== undefined && withDetails[current]) || undefined}
      onValueChange={(id: string) => onPick(id)}
      value={current ?? null}
    >
      <div className={styles.strip} ref={strip}>
        <Tabs.List aria-label={t("drawings")} className={styles.tabs}>
          {drawings.map(({ id, title }) => {
            const changed = changes[id];
            return (
              <Tabs.Tab
                className={styles.tab}
                data-projections-tab={id}
                data-same={changed && !hasChanged(changed) ? "" : undefined}
                key={id}
                title={title}
                value={id}
              >
                {labels.get(id)}
                {changed && hasChanged(changed) && <Counts {...changed} />}
              </Tabs.Tab>
            );
          })}
          {last && (
            <Tabs.Tab className={styles.tab} data-same="" value={last.id}>
              {last.label}
            </Tabs.Tab>
          )}
          <Tabs.Indicator />
        </Tabs.List>
      </div>
      <div className={styles.panels}>
        {current === undefined && <Waiting>{t("comparing")}</Waiting>}
        {drawings
          .filter(({ id }) => loaded.includes(id) || id === current)
          .map(({ id }) => (
            <Tabs.Panel className={styles.panel} keepMounted key={id} value={id}>
              <Drawing
                after={after}
                before={before}
                conversation={conversation}
                head={() => head(id)}
                id={id}
                onDetails={(isOpen) => setWithDetails((all) => ({ ...all, [id]: isOpen }))}
                onReady={() => setReady((all) => (all.includes(id) ? all : [...all, id]))}
                onDrawn={(now) => set(id, now)}
                session={session}
              />
            </Tabs.Panel>
          ))}
        {last && (
          <Tabs.Panel className={styles.panel} value={last.id}>
            {last.content}
          </Tabs.Panel>
        )}
      </div>
    </Tabs.Root>
  );
}

function Counts({ added, removed, modified }: Changes) {
  const { t } = useMessages(messages);
  return (
    <span aria-label={t("changes", added, removed, modified)} className={styles.counts} role="img">
      {added > 0 && <span data-added="">+{added}</span>}
      {removed > 0 && <span data-removed="">−{removed}</span>}
      {modified > 0 && <span data-modified="">~{modified}</span>}
    </span>
  );
}

const hasChanged = (changes: Changes | null | undefined) => !!changes && changes.added + changes.removed + changes.modified > 0;

/** `null`: it can't be told, for example because the drawing runs code and nobody pressed Run yet. */
type Known = Readonly<Record<string, Changes | null>>;

/** The first that turns out to have changed, without waiting for slower ones. It stays open once the others are known. */
function firstChanged(drawings: Props["drawings"], known: Known): string | undefined {
  const changed = drawings.find(({ id }) => hasChanged(known[id]));
  if (changed) return changed.id;
  return drawings.every(({ id }) => known[id] !== undefined) ? drawings[0]?.id : undefined;
}

function useChanges({ session, conversation, drawings, before, after }: Pick<Props, "session" | "conversation" | "drawings" | "before" | "after">) {
  const action = useAction();
  const { helper } = useHelper(session);
  const [changes, setChanges] = useState<Known>({});
  const set = (id: string, found: Changes | null) => setChanges((all) => ({ ...all, [id]: found }));
  const count = useEffectEvent(async (id: string) => {
    if (!helper || !before) return;
    // It draws the page too, so the tab opens at once.
    const what = { conversation, id, before, ...(after && { after }), run: false, again: false };
    for (const old of [true, false]) {
      const result = await action.overlap((ctx) => helper.draw({ ...what, old }, ctx));
      const drawn = result.kind === "done" && result.value.kind === "drawn" ? result.value : undefined;
      set(id, drawn?.changes ?? null);
      if (!drawn?.isOld) return;
    }
  });
  const isReady = helper !== undefined;
  const ids = drawings.map(({ id }) => id).join("\n");
  useEffect(() => {
    if (!isReady) return;
    let gone = false;
    const left = ids ? ids.split("\n") : [];
    const next = async () => {
      for (let id = left.shift(); id !== undefined && !gone; id = left.shift()) await count(id);
    };
    for (let each = 0; each < AT_ONCE; each++) void next();
    return () => {
      gone = true;
    };
  }, [isReady, ids]);
  return { changes, set };
}
