import { Button, ButtonLink } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type SelectionRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
  ArrowBackIcon,
  CalendarMonthIcon,
  ErrorLine,
  NotAvailable,
  type RouteShape,
  useAction,
  useLinks,
  useMessages,
  useSelection,
  useThing,
  useThings,
  useWorkspace,
  type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { Automation, type AutomationProps, READ } from "./automation.tsx";
import styles from "./automations.module.css";
import { AllAutomations, type AutomationId, AutomationKind, type AutomationSummary, OverviewKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { automations as plugin } from "./plugin.ts";
import { momentText, planText, useNow } from "./words.ts";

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
type Group = "attention" | "comingUp" | "byWebhook" | "off";

/** What asks for a look comes first, then what runs next. */
function groupOf({ summary }: Row): Group {
  if (summary === null || summary.phase === "paused" || summary.phase === "done")
    return summary?.last === "failed" && summary.phase === "done" ? "attention" : "off";
  if (summary.last === "failed") return "attention";
  return summary.phase === "webhook" ? "byWebhook" : "comingUp";
}

export function Overview({ route }: { readonly route: ViewRoute<Shown> }) {
  const { t } = useMessages(messages);
  const action = useAction();
  const list = useSelection(AllAutomations, { workspace: PI_WORKSPACE, screen: plugin.id("overview") });
  if (list.kind === "failed") return <ErrorLine text={list.error} />;
  if (list.kind !== "ready") return null;
  const rows = list.rows.map(rowOf);
  const shown = route.value;
  if (shown !== undefined) return <One {...shown} />;
  if (rows.length === 0) return <None />;
  const groups = Map.groupBy(rows, groupOf);
  return (
    <div className={styles.page}>
      <h1 className={`${styles.title} ${styles.said}`}>{t("all")}</h1>
      {(["attention", "comingUp", "byWebhook", "off"] as const).map((group) => {
        const found = groups.get(group);
        if (found === undefined) return null;
        return (
          <section key={group}>
            <h2 className={styles.heading}>{t(group)}</h2>
            <ul className={styles.list}>
              {found
                .toSorted((a, b) => (a.summary?.nextAt ?? 0) - (b.summary?.nextAt ?? 0))
                .map((row) => (
                  <Item key={row.thing} onOpen={() => route.go({ workspace: row.workspace, thing: row.thing })} row={row} />
                ))}
            </ul>
          </section>
        );
      })}
      {list.moreAfter ? (
        <Button hierarchy="tertiary" onClick={() => void action.run((ctx) => list.more(ctx))} pending={action.pending}>
          {t("more")}
        </Button>
      ) : null}
      <ErrorLine text={action.error} />
      <p className={styles.quiet}>{t("addMore")}</p>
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
  const place = useWorkspace(row.workspace, INFO);
  const session = place.kind === "ready" ? place.held.data.info.name : "";
  const { summary } = row;
  const plan = summary?.when === undefined ? "" : planText(summary.when, t);
  return (
    <li className={styles.item}>
      <button className={styles.open} onClick={onOpen} type="button">
        <span className={styles.name}>{row.name}</span>
        <span className={styles.line}>{[plan, session].filter((part) => part !== "").join(" · ")}</span>
        <Side now={now} summary={summary} />
      </button>
    </li>
  );
}

/** At the end of a row: the one thing to know now. */
function Side({ summary, now }: { readonly summary: AutomationSummary | null; readonly now: number }) {
  const { t } = useMessages(messages);
  if (summary === null) return null;
  if (summary.last === "working" || summary.last === "checking") return <span className={styles.when}>{t("working")}</span>;
  if (summary.phase === "paused") return <span className={styles.when}>{t("paused")}</span>;
  if (summary.last === "failed")
    return (
      <span className={styles.when} data-state="failed">
        {t("lastFailed")}
      </span>
    );
  if (summary.phase === "done") return <span className={styles.when}>{t("done")}</span>;
  return summary.nextAt === undefined ? null : <span className={styles.when}>{momentText(summary.nextAt, now)}</span>;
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

function None() {
  const { t } = useMessages(messages);
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>{t("noneTitle")}</h1>
      <div className={styles.prose}>
        <p>{t("none")}</p>
        <ul className={styles.examples}>
          {(["example1", "example2", "example3"] as const).map((example) => (
            <li key={example}>{t(example)}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
