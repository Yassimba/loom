import { Button, SideNavigation } from "@earendil-works/elanor-react";
import { bool, nullable, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { messages as sessionMessages } from "@earendil-works/pi-roam/v1/sessions";
import { FolderIcon, FolderOpenIcon, GroupIcon, KeyboardArrowDownIcon, plugin, useMessages, usePageSlot, usePreHold } from "@earendil-works/pi-roam/v1/web";
import { type RailModel, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, memo, type ReactNode, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTaggedSessions } from "../person-tags/follow.ts";
import { tagFold, useFolderMarks } from "../person-tags/marks.tsx";
import type { SharedPi } from "./contract.ts";
import { messages } from "./messages.ts";
import { sharedPis as shared } from "./plugin.ts";
import { byProject, rowsOf, type SharedRow } from "./repo.ts";
import { OWNED, railRowOf, sharedModel } from "./session-row.tsx";
import styles from "./shared-pis.module.css";
import { folderEnd, isWorking } from "./shared-session.ts";
import { useOwnRepos, useSharedPis } from "./use-shared.ts";

/** What the person opened or closed, kept on this device; `null`: as it starts. */
const Folds = plugin(shared.name).pageSlot<boolean | null>("fold", { initial: null, stored: { version: 1, schema: nullable(bool()) } });

/** Where the group stands: at the foot of the Threads plugin's tab, or in Pi's own list of projects. Each has its own look. */
type Place = "threads" | "projects";

type InRail = { model: RailModel };

/** The group in Pi's own list, above its Archive, and the sessions on your own repositories under your projects. */
export function InProjects({ model }: InRail) {
  const pis = useSharedPis();
  const repos = useOwnRepos();
  const { under, others } = useMemo(() => byProject(pis ?? [], repos), [pis, repos]);
  return (
    <>
      {under.map(({ project, sessions }) => (
        <UnderProject key={project} project={project as WorkspaceId} sessions={sessions} model={model} />
      ))}
      <Shared place="projects" pis={others} model={model} />
    </>
  );
}

/** Other people's sessions in a folder of their own. Pi has no place for one in an open project: it goes in after its rows by itself. */
function UnderProject({ project, sessions, model }: InRail & { project: WorkspaceId; sessions: SharedRow[] }) {
  const open = model.state.useOpening(project) !== "folded";
  useFolderMarks(useAnyTagged(sessions.map(({ row }) => row)) ? [project] : []);
  const { here, box } = useBox(open, (rail, own) => {
    const level = rail.querySelector(`[data-coding-level="${CSS.escape(project)}"]`);
    if (level && level.nextSibling !== own) level.after(own);
    return !!level;
  });
  return (
    <>
      <span hidden ref={here} />
      {box &&
        createPortal(
          <Group slot={`under:${project}`} startsOpen Icon={GroupIcon} sessions={sessions.map(({ row }) => row)}>
            <Sessions sessions={sessions} model={model} owned />
          </Group>,
          box,
        )}
    </>
  );
}

/** The group among those of the Threads plugin, which has no place for others: it goes in above Settled by itself. */
export function InThreads({ model }: InRail) {
  const pis = useSharedPis();
  const { here, box } = useBox(!!pis?.length, (rail, own) => {
    const settled = rail.querySelector('[data-threads-group="settled"]');
    if (settled && own.nextSibling !== settled) settled.before(own);
    return !!settled;
  });
  return (
    <>
      <span hidden ref={here} />
      {box && createPortal(<Shared place="threads" pis={pis ?? []} model={model} />, box)}
    </>
  );
}

/** An element of our own in the sidebar around `here`. `put` places it, again after each change there, and says whether it could. */
function useBox(any: boolean, put: (rail: Element, own: HTMLElement) => boolean) {
  const here = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<HTMLElement>();
  const place = useEffectEvent(put);
  useLayoutEffect(() => {
    const rail = here.current?.closest("nav");
    if (!rail || !any) return;
    const own = document.createElement("div");
    own.className = styles.box ?? "";
    const again = () => setBox(place(rail, own) ? own : undefined);
    again();
    // A closed folder, or another tab, takes the place away, and brings it back as a new one.
    const watch = new MutationObserver(again);
    watch.observe(rail, { childList: true, subtree: true });
    return () => {
      watch.disconnect();
      own.remove();
      setBox(undefined);
    };
  }, [any]);
  return { here, box };
}

/** The sessions other people share with you, by person and project. Nothing for anyone but the owner. */
function Shared({ place, pis, model }: InRail & { place: Place; pis: readonly SharedPi[] }) {
  const shown = useShownSession();
  if (!pis.length) return null;
  const sessions = pis.flatMap((pi) => pi.sessions);
  return (
    <Group
      slot="all"
      place={place}
      startsOpen={sessions.some(({ session }) => session === shown)}
      Icon={place === "projects" ? GroupIcon : undefined}
      sessions={sessions}
    >
      {pis.map((pi) => (
        <Person key={pi.pi} pi={pi} model={model} />
      ))}
    </Group>
  );
}

/** A fold of shared sessions: closed, it says how many are in it, or that one is working. */
function Group({ sessions, ...fold }: Omit<FoldProps, "name" | "end">) {
  const { t } = useMessages(messages);
  const end = (open: boolean) => !open && (isWorking(sessions) ? <Working /> : <span className={styles.count}>{sessions.length || ""}</span>);
  return <Fold {...fold} sessions={sessions} name={t("sessions")} end={end} />;
}

function Person({ pi, model }: InRail & { pi: SharedPi }) {
  const projects = Map.groupBy(rowsOf(pi), ({ row }) => row.project?.id);
  return (
    <Folder name={pi.owner} slot={pi.pi} sessions={pi.sessions} status={pi.status}>
      {[...projects].map(([id, sessions]) =>
        id ? (
          <Folder key={id} name={sessions[0]?.row.project?.name ?? ""} slot={`${pi.pi}:${id}`} sessions={sessions.map(({ row }) => row)}>
            <Sessions sessions={sessions} model={model} />
          </Folder>
        ) : (
          <Sessions key="" sessions={sessions} model={model} />
        ),
      )}
    </Folder>
  );
}

type FolderProps = Pick<FoldProps, "name" | "slot" | "sessions" | "children"> & { status?: SharedPi["status"] };
function Folder({ sessions, status = "online", ...fold }: FolderProps) {
  const { t } = useMessages(messages);
  const end = (open: boolean) => {
    const says = folderEnd(status, sessions, open);
    return says === "working" ? <Working /> : says && <span className={styles.note}>{t(says)}</span>;
  };
  return <Fold {...fold} sessions={sessions} startsOpen Icon={FolderIcon} OpenIcon={FolderOpenIcon} end={end} />;
}

function useAnyTagged(sessions: SharedPi["sessions"]) {
  const tagged: ReadonlySet<string> = useTaggedSessions();
  return sessions.some(({ session }) => tagged.has(session));
}

type FoldProps = {
  name: string;
  slot: string;
  place?: Place;
  startsOpen?: boolean;
  /** All that are in it: closed, it is highlighted for a tag in one. */
  sessions: SharedPi["sessions"];
  Icon?: ComponentType | undefined;
  OpenIcon?: ComponentType;
  end: (open: boolean) => ReactNode;
  children: ReactNode;
};
function Fold({ name, slot, place, startsOpen = false, sessions, Icon, OpenIcon = Icon, end, children }: FoldProps) {
  const [chosen, setChosen] = usePageSlot(Folds, slot);
  const label = useId();
  const open = chosen ?? startsOpen;
  const tagged = useAnyTagged(sessions);
  const ShownIcon = open ? OpenIcon : Icon;
  return (
    <section aria-labelledby={label} className={styles.group}>
      <Button aria-expanded={open} className={styles.fold} data-place={place} {...tagFold(tagged)} hierarchy="tertiary" onClick={() => setChosen(!open)}>
        {ShownIcon && (
          <span className={styles.icon}>
            <ShownIcon />
          </span>
        )}
        <span id={label} className={styles.name} data-tag-name="">
          {name}
        </span>
        {end(open)}
        <span aria-hidden className={styles.chevron}>
          <KeyboardArrowDownIcon />
        </span>
      </Button>
      {open && <div className={styles.inside}>{children}</div>}
    </section>
  );
}

function useShownSession() {
  const route = useRoute();
  return route.kind === "target" || route.kind === "at" ? route.target.workspace : undefined;
}

/** The comet of Pi's own sidebar. */
function Working() {
  const { t } = useMessages(sessionMessages);
  return (
    <span role="img" aria-label={t("markWorking")}>
      <WorkingMark working />
    </span>
  );
}

const SHOWN = 5;
/** `owned`: of several people, so each says whose it is. */
function Sessions({ sessions, model, owned = false }: InRail & { sessions: readonly SharedRow[]; owned?: boolean }) {
  const [all, setAll] = useState(false);
  const { t } = useMessages(messages);
  const tagged: ReadonlySet<string> = useTaggedSessions();
  // A tagged one is never among those left out.
  const sorted = sessions.toSorted((a, b) => Number(tagged.has(b.row.session)) - Number(tagged.has(a.row.session)));
  const shared = useMemo(() => sharedModel(model, owned ? OWNED : undefined), [model, owned]);
  return (
    <SideNavigation.Root>
      <SideNavigation.List className={styles.sessions}>
        {(all ? sorted : sorted.slice(0, SHOWN)).map((each) => (
          <Session key={each.row.session} {...each} model={shared} />
        ))}
      </SideNavigation.List>
      {!all && sessions.length > SHOWN && (
        <Button className={styles.more} hierarchy="tertiary" onClick={() => setAll(true)}>
          {t("all", sessions.length)}
        </Button>
      )}
    </SideNavigation.Root>
  );
}

/** How long a pointer rests on a session before its screen is asked for: another Pi is far, and passing over is no wish. */
const REST = 60;
const Session = memo(function Session({ model, away, ...shared }: InRail & SharedRow) {
  const { t } = useMessages(messages);
  const preHold = usePreHold();
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const row = railRowOf({ ...shared, away }, t("unnamed"));
  const leave = () => clearTimeout(resting.current);
  useEffect(() => leave, []);
  return (
    <SideNavigation.Item
      className={away ? styles.lastKnown : undefined}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse" && !away) resting.current = setTimeout(() => model.press(row, preHold), REST);
      }}
      onPointerLeave={leave}
    >
      <RailRowView model={model} row={row} />
    </SideNavigation.Item>
  );
});
