import { Button, SideNavigation } from "@earendil-works/elanor-react";
import { bool, nullable, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { messages as sessionMessages } from "@earendil-works/pi-roam/v1/sessions";
import { FolderIcon, FolderOpenIcon, GroupIcon, KeyboardArrowDownIcon, plugin, useLinks, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { markOf, SessionMark, type SessionStatus, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import {
  type ComponentType,
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { RemoteSession, SharedPi } from "./contract.ts";
import { messages } from "./messages.ts";
import { sharedPis as shared } from "./plugin.ts";
import { byProject, type SessionUnder } from "./repo.ts";
import styles from "./shared-pis.module.css";
import { folderEnd, isWorking } from "./shared-session.ts";
import { useOwnRepos, useSharedPis } from "./use-shared.ts";

/** What the person opened or closed, kept on this device; `null`: as it starts. */
const Folds = plugin(shared.name).pageSlot<boolean | null>("fold", { initial: null, stored: { version: 1, schema: nullable(bool()) } });

/** Where the group stands: at the foot of the Threads plugin's tab, or in Pi's own list of projects. Each has its own look. */
type Place = "threads" | "projects";

/** The group in Pi's own list, above its Archive, and the sessions on your own repositories under your projects. */
export function InProjects() {
  const pis = useSharedPis();
  const repos = useOwnRepos();
  const { under, others } = useMemo(() => byProject(pis ?? [], repos), [pis, repos]);
  return (
    <>
      {[...under].map(([project, sessions]) => (
        <UnderProject key={project} project={project} sessions={sessions} />
      ))}
      <Shared place="projects" pis={others} />
    </>
  );
}

/** Pi has no place for rows in an open project: they go in after its own by themselves. */
function UnderProject({ project, sessions }: { project: string; sessions: SessionUnder[] }) {
  const { here, box } = useBox(true, (rail, own) => {
    const level = rail.querySelector(`[data-coding-level="${CSS.escape(project)}"]`);
    if (level && level.nextSibling !== own) level.after(own);
    return !!level;
  });
  return (
    <>
      <span hidden ref={here} />
      {box && createPortal(<Sessions sessions={sessions} />, box)}
    </>
  );
}

/** The group among those of the Threads plugin, which has no place for others: it goes in above Settled by itself. */
export function InThreads() {
  const pis = useSharedPis();
  const { here, box } = useBox(!!pis?.length, (rail, own) => {
    const settled = rail.querySelector('[data-threads-group="settled"]');
    if (settled && own.nextSibling !== settled) settled.before(own);
    return !!settled;
  });
  return (
    <>
      <span hidden ref={here} />
      {box && createPortal(<Shared place="threads" pis={pis ?? []} />, box)}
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
function Shared({ place, pis }: { place: Place; pis: readonly SharedPi[] }) {
  const { t } = useMessages(messages);
  const shown = useShownSession();
  if (!pis.length) return null;
  const sessions = pis.flatMap((pi) => pi.sessions);
  return (
    <Fold
      name={t("sessions")}
      slot="all"
      place={place}
      startsOpen={sessions.some(({ session }) => session === shown)}
      Icon={place === "projects" ? GroupIcon : undefined}
      end={(open) => !open && (isWorking(sessions) ? <Mark status="working" /> : <span className={styles.count}>{sessions.length || ""}</span>)}
    >
      {pis.map((pi) => (
        <Person key={pi.pi} pi={pi} />
      ))}
    </Fold>
  );
}

function Person({ pi }: { pi: SharedPi }) {
  const projects = Map.groupBy(pi.sessions, ({ project }) => project?.id);
  return (
    <Folder name={pi.owner} slot={pi.pi} sessions={pi.sessions} status={pi.status}>
      <div className={pi.status === "online" ? undefined : styles.lastKnown}>
        {[...projects].map(([id, sessions]) =>
          id ? (
            <Folder key={id} name={sessions[0]?.project?.name ?? ""} slot={`${pi.pi}:${id}`} sessions={sessions}>
              <Sessions sessions={sessions} />
            </Folder>
          ) : (
            <Sessions key="" sessions={sessions} />
          ),
        )}
      </div>
    </Folder>
  );
}

type FolderProps = Pick<FoldProps, "name" | "slot" | "children"> & { sessions: readonly RemoteSession[]; status?: SharedPi["status"] };
function Folder({ sessions, status = "online", ...fold }: FolderProps) {
  const { t } = useMessages(messages);
  const end = (open: boolean) => {
    const says = folderEnd(status, sessions, open);
    return says === "working" ? <Mark status="working" /> : says && <span className={styles.note}>{t(says)}</span>;
  };
  return <Fold {...fold} startsOpen Icon={FolderIcon} OpenIcon={FolderOpenIcon} end={end} />;
}

/** How many folds a line stands in, for `--rail-depth`. Pi's own tree counts the same way, but does not export it. */
const Depth = createContext(0);

type FoldProps = {
  name: string;
  slot: string;
  place?: Place;
  startsOpen?: boolean;
  Icon?: ComponentType | undefined;
  OpenIcon?: ComponentType;
  end: (open: boolean) => ReactNode;
  children: ReactNode;
};
function Fold({ name, slot, place, startsOpen = false, Icon, OpenIcon = Icon, end, children }: FoldProps) {
  const [chosen, setChosen] = usePageSlot(Folds, slot);
  const label = useId();
  const depth = useContext(Depth) + 1;
  const open = chosen ?? startsOpen;
  const ShownIcon = open ? OpenIcon : Icon;
  return (
    <section aria-labelledby={label}>
      <Button aria-expanded={open} className={styles.fold} data-place={place} hierarchy="tertiary" onClick={() => setChosen(!open)}>
        {ShownIcon && (
          <span className={styles.icon}>
            <ShownIcon />
          </span>
        )}
        <span id={label} className={styles.name}>
          {name}
        </span>
        {end(open)}
        <span aria-hidden className={styles.chevron}>
          <KeyboardArrowDownIcon />
        </span>
      </Button>
      {open && (
        <div style={{ "--rail-depth": depth } as CSSProperties}>
          <Depth value={depth}>{children}</Depth>
        </div>
      )}
    </section>
  );
}

function useShownSession() {
  const route = useRoute();
  return route.kind === "target" || route.kind === "at" ? route.target.workspace : undefined;
}

/** The mark Pi gives its own sessions, else how long ago something happened. */
function End({ attention, touchedAt }: Pick<RemoteSession, "attention" | "touchedAt">) {
  const status = markOf({ attention, summary: null, marks: {} });
  return status === "idle" ? <TimeAgo at={touchedAt} className={styles.time} /> : <Mark status={status} />;
}

/** A working session has the comet of Pi's own sidebar, which `SessionMark` does not draw. */
function Mark({ status }: { status: Exclude<SessionStatus, "idle"> }) {
  const { t } = useMessages(sessionMessages);
  if (status !== "working") return <SessionMark status={status} />;
  return (
    <span role="img" aria-label={t("markWorking")}>
      <WorkingMark working />
    </span>
  );
}

const SHOWN = 5;
function Sessions({ sessions }: { sessions: readonly (RemoteSession & Partial<SessionUnder>)[] }) {
  const [all, setAll] = useState(false);
  const links = useLinks();
  const shown = useShownSession();
  const { t } = useMessages(messages);
  return (
    <SideNavigation.Root>
      <SideNavigation.List>
        {(all ? sessions : sessions.slice(0, SHOWN)).map(({ session, name, attention, touchedAt, owner, away }) => (
          <SideNavigation.Item key={session}>
            <SideNavigation.Link
              className={away ? `${styles.session} ${styles.lastKnown}` : styles.session}
              active={session === shown}
              href={links.href({ kind: "workspace", workspace: session as WorkspaceId })}
              title={name}
              iconEnd={<End attention={attention} touchedAt={touchedAt} />}
            >
              <span className={styles.label}>
                <span className={styles.sessionName}>{name || t("unnamed")}</span>
                {owner !== undefined && (
                  <span className={styles.owner}>
                    <GroupIcon />
                    <span className={styles.ownerName}>{owner}</span>
                  </span>
                )}
              </span>
            </SideNavigation.Link>
          </SideNavigation.Item>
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
