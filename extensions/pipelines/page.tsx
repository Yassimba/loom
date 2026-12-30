import { Button, ButtonLink, Collapsible, EmptyState, Skeleton } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
  ChevronRightIcon,
  ErrorLine,
  MonitoringIcon,
  SearchField,
  useAction,
  useHeld,
  useLinks,
  useMe,
  useMessages,
  useThings,
  useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useCallback, useDeferredValue, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Connect, ConnectLine } from "./connect.tsx";
import { type Change, PageKind, Pipelines, type Problem, type Repo, type Running } from "./contract.ts";
import { HeatMap, type Shown } from "./heat.tsx";
import { messages } from "./messages.ts";
import { More } from "./parts.tsx";
import styles from "./pipelines.module.css";
import { BrokenRow, ChangeRow, type Doing, RunningRow } from "./rows.tsx";
import { byNeed, isOld, matches, type Need, namesOf, needOf } from "./src/need.ts";
import { agoText, type T } from "./words.ts";

const READ = ["repos", "changes", "running", "problems", "checkedAt"] as const;
const INFO = ["info"] as const;
const POLL_MS = { busy: 12_000, calm: 30_000 };
/** Older than this, what the page shows is from before Pi or this page was away. */
const STALE_MS = 3 * 60_000;
const FRESH_SHOWN = 8;
const FOUND_SHOWN = 6;
/** How wide the lines are that stand in for the first ones. */
const SOON = ["52%", "38%", "61%", "45%"] as const;

function useOwner(): boolean {
  const me = useMe();
  return me?.kind === "person" && me.owner;
}

/** In the sidebar: the way to the page, for who may see it. */
export function PipelinesLink() {
  return useOwner() ? <Link /> : null;
}

function Link() {
  const { t } = useMessages(messages);
  const route = useRoute();
  const links = useLinks();
  const things = useThings(PI_WORKSPACE, { kind: PageKind });
  const top = useWorkspace(PI_WORKSPACE, INFO);
  const thing = things.kind === "ready" ? things.rows[0]?.thing : undefined;
  if (thing === undefined || top.kind !== "ready") return null;
  const { workspace } = top.held.data.info;
  const href = links.href({ kind: "thing", workspace, thing }, { kind: "app", app: CodingApp, piece: [] });
  const here = (route.kind === "target" || route.kind === "at") && route.target.kind === "thing" && route.target.thing === thing;
  return (
    <ButtonLink aria-current={here ? "page" : undefined} className={styles.link} hierarchy="tertiary" href={href} iconStart={<MonitoringIcon />}>
      {t("title")}
    </ButtonLink>
  );
}

/** Marks the page's own row among Pi's things, which the link above makes a second one; the styles hide it. */
export function OwnRow() {
  return <span data-pipelines-own-row="" />;
}

export function PipelinesPage() {
  const { t } = useMessages(messages);
  const me = useMe();
  const owner = useOwner();
  if (me === undefined) return null;
  return owner ? <Overview /> : <p className={styles.quiet}>{t("mayNot")}</p>;
}

/** The time now, right to half a minute: what counts seconds does so itself. */
function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Reads again while the page is in view, sooner while something runs. */
function usePolling(read: (() => void) | undefined, busy: boolean) {
  const again = useEffectEvent(() => {
    if (document.visibilityState !== "hidden") read?.();
  });
  const ready = read !== undefined;
  useEffect(() => {
    if (!ready) return;
    const now = () => again();
    now();
    document.addEventListener("visibilitychange", now);
    return () => document.removeEventListener("visibilitychange", now);
  }, [ready]);
  useEffect(() => {
    if (!ready) return;
    const timer = setInterval(() => again(), busy ? POLL_MS.busy : POLL_MS.calm);
    return () => clearInterval(timer);
  }, [ready, busy]);
}

function Overview() {
  const hold = useHeld(Pipelines, {}, READ);
  const poll = useAction();
  const plain = hold.kind === "ready" ? hold.held.plain : undefined;
  const busy = hold.kind === "ready" && hold.held.data.running.length > 0;
  usePolling(plain && (() => void poll.overlap((ctx) => plain.refresh({ manual: false }, ctx))), busy);
  const now = useNow();
  if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
  if (hold.kind !== "ready" || !plain) return null;
  return (
    <Board {...hold.held.data} now={now} plain={plain}>
      <ErrorLine text={poll.error} />
    </Board>
  );
}

type Item = { readonly at: number; readonly need: Need } & ({ readonly change: Change } | { readonly broken: Repo });
type BoardProps = {
  readonly repos: readonly Repo[];
  readonly changes: readonly Change[];
  readonly running: readonly Running[];
  readonly problems: readonly Problem[];
  readonly checkedAt: number;
  readonly now: number;
  readonly plain: Doing;
  readonly children: ReactNode;
};

const BROKEN: Need = { group: "you", reason: "failed", act: "fix", rank: 0 };

const needsToken = ({ why }: Problem) => why === "signedOut";

function Board({ repos, changes, running, problems: all, checkedAt, now, plain, children }: BoardProps) {
  const { t } = useMessages(messages);
  const problems = all.filter((problem) => !needsToken(problem));
  const sites = all.filter(needsToken);
  const [connecting, setConnecting] = useState(false);
  const reading = useAction();
  const [typed, setTyped] = useState("");
  const [opened, setOpened] = useState("");
  const [project, setProject] = useState<Shown>();
  const [more, setMore] = useState<ReadonlySet<string>>(new Set());
  const page = useRef<HTMLDivElement>(null);
  useSearchKey(page);

  // The field shows each letter at once; the lists follow when there is time.
  const query = useDeferredValue(typed.trim());
  const names = useMemo(() => namesOf(repos), [repos]);
  /** Shows all of a list, or folds it again. */
  const showMore = useCallback(
    (part: string) => setMore((before) => new Set(before.has(part) ? [...before].filter((it) => it !== part) : [...before, part])),
    [],
  );
  const onOpen = useCallback((id: string) => setOpened((before) => (before === id ? "" : id)), []);
  const row = useMemo(() => {
    const nameOf = (repo: string) => names.get(repo) ?? repo.slice(repo.lastIndexOf("/") + 1);
    return { now, nameOf, plain, opened, onOpen };
  }, [now, names, plain, opened, onOpen]);
  const { yours, others, listed } = useMemo(() => {
    const people = changes.filter((change) => !change.bot);
    const found = people.filter((it) => query === "" || matches(query, it.title, it.repo, it.author, it.branch, `!${it.number} #${it.number}`));
    const broken = repos.filter((it) => it.mainState === "failed" && (query === "" || matches(query, it.id, it.main)));
    const yours: Item[] = [
      ...found.map((change) => ({ change, need: needOf(change), at: change.updatedAt })).filter(({ need }) => need.group === "you"),
      ...broken.map((it) => ({ broken: it, need: BROKEN, at: it.mainAt })),
    ].sort(byNeed(now));
    const others = query === "" ? [] : found.filter((it) => ["others", "draft"].includes(needOf(it).group)).sort((a, b) => b.updatedAt - a.updatedAt);
    const holding = new Set(found.map(({ repo }) => repo));
    const listed = repos.filter((it) => query === "" || matches(query, it.id) || holding.has(it.id));
    return { yours, others, listed };
  }, [repos, changes, query, now]);
  const fresh = yours.filter(({ at }) => !isOld(at, now)).length;
  const shownYours = query !== "" || more.has("yours") ? yours.length : Math.min(FRESH_SHOWN, fresh);
  const going = running.filter((it) => query === "" || matches(query, it.title, it.repo));
  const busy = running.map(({ repo }) => repo).join(" ");
  const nothing = query !== "" && checkedAt > 0 && yours.length + going.length + others.length + listed.length === 0;

  const empty = repos.length === 0 && changes.length === 0;
  const isReading = checkedAt === 0 || reading.pending;
  if (sites.length > 0 && (connecting || (empty && !isReading)))
    return (
      <div className={styles.page}>
        <h1 className={styles.hidden}>{t("title")}</h1>
        <Connect
          onClose={empty ? undefined : () => setConnecting(false)}
          onConnected={() => {
            setConnecting(false);
            void reading.run((ctx) => plain.refresh({ manual: false }, ctx));
          }}
          plain={plain}
          sites={sites}
        />
      </div>
    );

  return (
    <div className={styles.page} ref={page}>
      <h1 className={styles.hidden}>{t("title")}</h1>
      <header className={styles.head}>
        <SearchField
          autoFocus={false}
          clearLabel={t("clear")}
          data={{ "data-pipelines-search": "" }}
          onChange={setTyped}
          placeholder={t("search")}
          value={typed}
        />
      </header>
      {children}
      <ErrorLine text={reading.error} />
      <ConnectLine onOpen={() => setConnecting(true)} sites={sites} />
      {checkedAt > 0 && now - checkedAt > STALE_MS && !sites.some(({ known }) => known) ? (
        <p className={styles.quiet} role="status">
          {t("stillReading", agoText(checkedAt, now))}
        </p>
      ) : null}
      {empty && isReading ? (
        <>
          <Reading t={t} />
          <Unread plain={plain} problems={problems} t={t} />
        </>
      ) : empty ? (
        <>
          <Unread plain={plain} problems={problems} t={t} />
          {problems.length > 0 ? null : (
            <EmptyState.Root>
              <EmptyState.Body>
                <EmptyState.Copy>
                  <EmptyState.Title level={2}>{t("none")}</EmptyState.Title>
                  <EmptyState.Description>{t("noneAbout")}</EmptyState.Description>
                </EmptyState.Copy>
              </EmptyState.Body>
            </EmptyState.Root>
          )}
        </>
      ) : (
        <>
          {yours.length === 0 && (query !== "" || checkedAt === 0) ? null : (
            <Section title={t("needsYou")}>
              {yours.length === 0 ? <p className={styles.quiet}>{t("nothingNeeds")}</p> : null}
              <ul className={styles.list}>
                {yours
                  .slice(0, shownYours)
                  .map((it) =>
                    "change" in it ? <ChangeRow {...row} change={it.change} key={it.change.id} /> : <BrokenRow {...row} key={it.broken.id} repo={it.broken} />,
                  )}
              </ul>
              {yours.length > shownYours ? (
                <More onClick={() => showMore("yours")}>{t(fresh > shownYours ? "showMore" : "showOld", yours.length - shownYours)}</More>
              ) : query === "" && more.has("yours") ? (
                <More onClick={() => showMore("yours")}>{t("showLess")}</More>
              ) : null}
            </Section>
          )}
          {going.length === 0 ? null : (
            <Section title={t("running")}>
              <ul className={styles.list}>
                {going.map((it) => (
                  <RunningRow {...row} change={changes.find(({ id }) => id === it.change)} key={`${it.repo} ${it.pipeline}`} running={it} />
                ))}
              </ul>
            </Section>
          )}
          {others.length === 0 ? null : (
            <Section title={t("others")}>
              <ul className={styles.list}>
                {others.slice(0, more.has("others") ? undefined : FOUND_SHOWN).map((change) => (
                  <ChangeRow {...row} change={change} key={change.id} />
                ))}
              </ul>
              {others.length > FOUND_SHOWN && !more.has("others") ? (
                <More onClick={() => showMore("others")}>{t("showMore", others.length - FOUND_SHOWN)}</More>
              ) : null}
            </Section>
          )}
          {listed.length === 0 ? null : <HeatMap changes={changes} names={names} onShow={setProject} repos={listed} row={row} running={busy} shown={project} />}
          {nothing ? <p className={styles.quiet}>{t("noMatch")}</p> : null}
          {checkedAt === 0 ? <Reading t={t} /> : null}
          <Unread plain={plain} problems={problems} t={t} />
        </>
      )}
    </div>
  );
}

/** `/` goes to the search, unless somebody is typing. */
function useSearchKey(page: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable], [role=dialog]")) return;
      const field = page.current?.querySelector<HTMLInputElement>("[data-pipelines-search]");
      if (!field) return;
      event.preventDefault();
      field.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [page]);
}

/** What was not read yet comes here. */
function Reading({ t }: { readonly t: T }) {
  return (
    <div>
      <p className={styles.quiet} role="status">
        {t("reading")}
      </p>
      {SOON.map((width) => (
        <div aria-hidden="true" className={styles.soonRow} key={width}>
          <Skeleton loading style={{ inlineSize: "60%" }} />
          <Skeleton loading style={{ inlineSize: width }} />
        </div>
      ))}
    </div>
  );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section>
      <h2 className={styles.heading}>{title}</h2>
      {children}
    </section>
  );
}

type UnreadProps = {
  readonly problems: readonly Problem[];
  readonly plain: Doing;
  readonly t: T;
};

/** The sites it could not read, in one line; what can be old now is said at once. */
function Unread({ problems, plain, t }: UnreadProps) {
  const asked = useAction();
  const stale = problems.filter(({ known }) => known);
  const unread = problems.filter((problem) => !stale.includes(problem));
  return (
    <div className={styles.foot}>
      {stale.map(({ host }) => (
        <p className={styles.quiet} key={host}>
          {t("stale", host)}
        </p>
      ))}
      {unread.length === 0 ? null : (
        <Collapsible.Root>
          <Collapsible.Trigger className={styles.fold}>
            {t("unread", unread.length)}
            <ChevronRightIcon />
          </Collapsible.Trigger>
          <Collapsible.Panel>
            <div className={styles.unread}>
              <ul className={styles.problems}>
                {unread.map((problem) => (
                  <li key={problem.host}>{problem.host}</li>
                ))}
              </ul>
              <Button
                density="compact"
                hierarchy="secondary"
                onClick={() => void asked.run((ctx) => plain.refresh({ manual: true }, ctx))}
                pending={asked.pending}
                semantic="neutral"
              >
                {t("refresh")}
              </Button>
              <ErrorLine text={asked.error} />
            </div>
          </Collapsible.Panel>
        </Collapsible.Root>
      )}
    </div>
  );
}
