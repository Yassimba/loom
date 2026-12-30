import { Button, ButtonLink, Collapsible, PageHeader } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type SelectionRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
  AddIcon,
  ArrowBackIcon,
  CalendarMonthIcon,
  ChevronRightIcon,
  ErrorLine,
  NotAvailable,
  type RouteShape,
  useAction,
  useLinks,
  useMessages,
  useSelection,
  useSheet,
  useThing,
  useThings,
  useWorkspace,
  type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import { Automation, type AutomationProps, READ } from "./automation.tsx";
import styles from "./automations.module.css";
import { AllAutomations, type AutomationId, AutomationKind, type AutomationSummary, OverviewKind } from "./contract.ts";
import { DaysAxis, DaysChart, daysText } from "./days.tsx";
import { NewAutomation } from "./form.tsx";
import { messages } from "./messages.ts";
import { automations as plugin } from "./plugin.ts";
import { type Draft, emptyDraft, whenOf } from "./src/draft.ts";
import { planText, useNow } from "./words.ts";

/** The automation the page shows; none: the list. */
export type Shown = { readonly workspace: WorkspaceId; readonly thing: AutomationId } | undefined;

const ID = /^[\w-]{1,64}$/;
export const overviewRoute: RouteShape<Shown> = {
  parse: ([workspace, thing, ...rest]) => {
    if (workspace === undefined) return { value: undefined, inner: [] };
    // They are looked up as the reader, so any id may stand here.
    if (thing === undefined || rest.length > 0 || !ID.test(workspace) || !ID.test(thing)) return undefined;
    return { value: { workspace: workspace as WorkspaceId, thing: thing as AutomationId }, inner: [] };
  },
  format: (shown) => (shown === undefined ? [] : [shown.workspace, shown.thing]),
};

const INFO = ["info"] as const;

/** The overview: its thing and its address; `undefined` until they are known. */
function useOverview() {
  const links = useLinks();
  const things = useThings(PI_WORKSPACE, { kind: OverviewKind });
  const top = useWorkspace(PI_WORKSPACE, INFO);
  const thing = things.kind === "ready" ? things.rows[0]?.thing : undefined;
  if (thing === undefined || top.kind !== "ready") return undefined;
  // An address names the place itself, never its alias.
  const { workspace } = top.held.data.info;
  return { thing, href: links.href({ kind: "thing", workspace, thing }, { kind: "app", app: CodingApp, piece: [] }) };
}

/** In the sidebar, below Search: where the overview is, and whether it shows. */
export function OverviewLink() {
  const { t } = useMessages(messages);
  const route = useRoute();
  const overview = useOverview();
  if (overview === undefined) return null;
  const here = (route.kind === "target" || route.kind === "at") && route.target.kind === "thing" && route.target.thing === overview.thing;
  return (
    <ButtonLink aria-current={here ? "page" : undefined} className={styles.link} hierarchy="tertiary" href={overview.href} iconStart={<CalendarMonthIcon />}>
      {t("all")}
    </ButtonLink>
  );
}

/** Marks the overview's own row among Pi's things, which the link above makes a second one; the styles hide it. */
export function OwnRow() {
  return <span data-automations-own-row="" />;
}

type Row = { readonly thing: AutomationId; readonly workspace: WorkspaceId; readonly name: string; readonly summary: AutomationSummary | null };
/** Whether it can still start by itself. A one-off that failed counts too: it asks for a look. */
const isOn = ({ summary }: Row) =>
  summary !== null && (summary.phase === "waiting" || summary.phase === "webhook" || (summary.phase === "done" && summary.last === "failed"));

/** Those whose last run failed first, then what runs next, then what waits for a call. */
function byUrgency(a: Row, b: Row): number {
  const rank = ({ summary }: Row) => (summary?.last === "failed" ? 0 : (summary?.nextAt ?? Number.MAX_SAFE_INTEGER));
  return rank(a) - rank(b);
}

export function Overview({ route }: { readonly route: ViewRoute<Shown> }) {
  const { t } = useMessages(messages);
  const action = useAction();
  const now = useNow();
  const sheet = useSheet();
  const [start, setStart] = useState<Partial<Draft>>({});
  const open = (draft: Partial<Draft>) => {
    setStart(draft);
    sheet.open("new");
  };
  const list = useSelection(AllAutomations, { workspace: PI_WORKSPACE, screen: plugin.id("overview") });
  if (list.kind === "failed") return <ErrorLine text={list.error} />;
  if (list.kind !== "ready") return null;
  const rows = list.rows.map(rowOf);
  const shown = route.value;
  if (shown !== undefined) return <One {...shown} />;
  const add = (
    <Button hierarchy="primary" iconStart={<AddIcon />} onClick={() => open({})}>
      {t("new")}
    </Button>
  );
  const form = sheet.isOpen("new") ? (
    <NewAutomation
      onClose={sheet.close}
      onMade={(made) => {
        sheet.close();
        route.go(made);
      }}
      start={start}
    />
  ) : null;
  if (rows.length === 0)
    return (
      <>
        <None onStart={open} />
        {form}
      </>
    );
  const { on = [], off = [] } = Object.groupBy(rows.toSorted(byUrgency), (row) => (isOn(row) ? "on" : "off"));
  const items = (some: readonly Row[]) => (
    <ul className={styles.list}>
      {some.map((row) => (
        <Item key={row.thing} onOpen={() => route.go({ workspace: row.workspace, thing: row.thing })} row={row} />
      ))}
    </ul>
  );
  return (
    <div className={styles.page}>
      <PageHeader.Root>
        <PageHeader.Row>
          <PageHeader.Title className={styles.said} level={1}>
            {t("all")}
          </PageHeader.Title>
          <PageHeader.Actions>{add}</PageHeader.Actions>
        </PageHeader.Row>
      </PageHeader.Root>
      <div>
        {on.length === 0 ? null : (
          <>
            <div className={styles.columns}>
              <DaysAxis dates={false} now={now} t={t} />
            </div>
            {items(on)}
          </>
        )}
        {off.length === 0 ? null : (
          <Collapsible.Root className={styles.off} defaultOpen={on.length === 0}>
            <Collapsible.Trigger className={styles.fold}>
              {t("off")}
              <ChevronRightIcon />
            </Collapsible.Trigger>
            <Collapsible.Panel>{items(off)}</Collapsible.Panel>
          </Collapsible.Root>
        )}
      </div>
      {list.moreAfter ? (
        <Button hierarchy="tertiary" onClick={() => void action.run((ctx) => list.more(ctx))} pending={action.pending}>
          {t("more")}
        </Button>
      ) : null}
      <ErrorLine text={action.error} />
      {form}
    </div>
  );
}

function rowOf({ row, parent, name, summary }: SelectionRow): Row {
  // The Selection holds automations alone, and the things layer checks a summary against its kind's.
  return { thing: row as AutomationId, workspace: parent, name, summary: summary as AutomationSummary | null };
}

function Item({ row, onOpen }: { readonly row: Row; readonly onOpen: () => void }) {
  const { t } = useMessages(messages);
  const now = useNow();
  const { summary } = row;
  return (
    <li>
      <button className={styles.open} onClick={onOpen} type="button">
        <span className={styles.name}>{row.name}</span>
        <span className={styles.line}>
          {summary?.when === undefined ? null : planText(summary.when, now, t)}
          <State summary={summary} />
        </span>
        <Strip row={row} />
      </button>
    </li>
  );
}

function Strip({ row }: { readonly row: Row }) {
  const { t } = useMessages(messages);
  const now = useNow();
  const hold = useThing(AutomationKind, row.workspace, row.thing, ["days", "planned"]);
  if (hold.kind !== "ready") return <span className={styles.strip} />;
  const { days, planned } = hold.held.data;
  return (
    <span className={styles.strip}>
      <DaysChart days={days} now={now} planned={planned} t={t} />
      <span className={styles.hidden}>{daysText(days, now, t)}</span>
    </span>
  );
}

/** Only what the plan and the days don't say. */
function State({ summary }: { readonly summary: AutomationSummary | null }) {
  const { t } = useMessages(messages);
  if (summary?.last === "working" || summary?.last === "checking") return <span>{t("working")}</span>;
  if (summary?.phase === "paused") return <span>{t("paused")}</span>;
  if (summary?.last === "failed") return <span data-state="failed">{t("failed")}</span>;
  return summary?.phase === "done" ? <span>{t("finished")}</span> : null;
}

function One({ workspace, thing }: NonNullable<Shown>) {
  const hold = useThing(AutomationKind, workspace, thing, READ);
  if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
  if (hold.kind === "unavailable") return <NotAvailable />;
  return hold.kind === "ready" ? <AutomationPage held={hold.held} thing={thing} workspace={workspace} /> : null;
}

/** One automation on a page of its own, wherever a link to it was: with its name, and the way to the others. */
export function AutomationPage({ workspace, thing, held }: AutomationProps) {
  const { t } = useMessages(messages);
  const overview = useOverview();
  const things = useThings(workspace, { kind: AutomationKind });
  const name = things.kind === "ready" ? things.rows.find((row) => row.thing === thing)?.name : undefined;
  return (
    <div className={styles.page}>
      {overview === undefined ? null : (
        <ButtonLink className={styles.back} hierarchy="tertiary" href={overview.href} iconStart={<ArrowBackIcon />}>
          {t("all")}
        </ButtonLink>
      )}
      <Automation held={held} name={name ?? ""} thing={thing} workspace={workspace} />
    </div>
  );
}

const EXAMPLES = [
  { name: "example1", task: "example1Task", draft: { repeat: "day", time: "08:00" } },
  { name: "example2", task: "example2Task", draft: { repeat: "weekdays", time: "09:30" } },
  { name: "example3", task: "example3Task", draft: { repeat: "week", weekday: 5, time: "16:00" } },
] as const;

function None({ onStart }: { readonly onStart: (draft: Partial<Draft>) => void }) {
  const { t } = useMessages(messages);
  return (
    <div className={styles.page}>
      <PageHeader.Root>
        <PageHeader.Row>
          <PageHeader.Title level={1}>{t("noneTitle")}</PageHeader.Title>
          <PageHeader.Actions>
            <Button hierarchy="primary" iconStart={<AddIcon />} onClick={() => onStart({})}>
              {t("new")}
            </Button>
          </PageHeader.Actions>
        </PageHeader.Row>
        <PageHeader.Description className={styles.quiet}>{t("none")}</PageHeader.Description>
      </PageHeader.Root>
      <ul className={styles.list}>
        {EXAMPLES.map(({ name, task, draft }) => {
          const when = whenOf({ ...emptyDraft(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone), ...draft });
          return (
            <li key={name}>
              <button className={styles.open} onClick={() => onStart({ ...draft, name: t(name), task: t(task) })} type="button">
                <span className={styles.name}>{t(name)}</span>
                <span className={styles.line}>{when === undefined || when.kind === "once" ? null : planText(when, 0, t)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
