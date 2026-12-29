import { Button, SideNavigation } from "@earendil-works/elanor-react";
import { bool, nullable, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { messages as sessionMessages } from "@earendil-works/pi-roam/v1/sessions";
import { FolderIcon, FolderOpenIcon, GroupIcon, KeyboardArrowDownIcon, plugin, useLinks, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { markOf, SessionMark, type SessionStatus, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { RemoteSession, SharedPi } from "./contract.ts";
import { messages } from "./messages.ts";
import { sharedPis as shared } from "./plugin.ts";
import styles from "./shared-pis.module.css";
import { useSharedPis } from "./use-shared.ts";

/** What the person opened or closed, kept on this device; `null`: as it starts. */
const Folds = plugin(shared.name).pageSlot<boolean | null>("fold", { initial: null, stored: { version: 1, schema: nullable(bool()) } });

/** Where the group stands: at the foot of the Threads plugin's tab, or in Pi's own list of projects. Each has its own look. */
type Place = "threads" | "projects";

/** The group in Pi's own list, above its Archive. */
export const InProjects = () => <Shared place="projects" />;

/** The group among those of the Threads plugin, which has no place for others: it goes in above Archived by itself. */
export function InThreads() {
  const pis = useSharedPis();
  const here = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<HTMLElement>();
  const any = !!pis?.length;
  useLayoutEffect(() => {
    const rail = here.current?.closest("nav");
    if (!rail || !any) return;
    const own = document.createElement("div");
    const put = () => {
      const archived = rail.querySelector('[data-threads-group="archived"]');
      if (archived && own.nextSibling !== archived) archived.before(own);
      setBox(archived ? own : undefined);
    };
    put();
    // Its other tab takes the groups away, and brings them back as new ones.
    const watch = new MutationObserver(put);
    watch.observe(rail, { childList: true, subtree: true });
    return () => {
      watch.disconnect();
      own.remove();
      setBox(undefined);
    };
  }, [any]);
  return (
    <>
      <span hidden ref={here} />
      {box && createPortal(<Shared place="threads" />, box)}
    </>
  );
}

/** The sessions other people share with you, by person and project. Nothing for anyone but the owner. */
function Shared({ place }: { place: Place }) {
  const { t } = useMessages(messages);
  const pis = useSharedPis();
  const shown = useShownSession();
  if (!pis?.length) return null;
  const sessions = pis.flatMap((pi) => pi.sessions);
  return (
    <Fold
      name={t("sessions")}
      slot="all"
      look={place}
      open={sessions.some(({ session }) => session === shown)}
      icon={place === "projects" ? <GroupIcon /> : undefined}
      end={
        sessions.some(({ attention }) => attention === "working") ? <Mark status="working" /> : <span className={styles.count}>{sessions.length || ""}</span>
      }
    >
      {pis.map((pi) => (
        <Person key={pi.pi} pi={pi} />
      ))}
    </Fold>
  );
}

function Person({ pi }: { pi: SharedPi }) {
  const { t } = useMessages(messages);
  const label = useId();
  const projects = Map.groupBy(pi.sessions, ({ project }) => project?.id);
  const away = pi.status !== "online";
  return (
    // The last known sessions stay while a connection comes back.
    <section aria-labelledby={label} data-away={away || undefined}>
      <div className={styles.person}>
        <span id={label} className={styles.name}>
          {pi.owner}
        </span>
        {(away || !pi.sessions.length) && <span className={styles.note}>{t(pi.status === "online" ? "nothing" : pi.status)}</span>}
      </div>
      {[...projects].map(([id, sessions]) =>
        id ? (
          <Fold
            key={id}
            name={sessions[0]?.project?.name ?? ""}
            slot={`${pi.pi}:${id}`}
            look="project"
            open
            icon={(open) => (open ? <FolderOpenIcon /> : <FolderIcon />)}
            end={sessions.some(({ attention }) => attention === "working") && <Mark status="working" />}
          >
            <Sessions sessions={sessions} />
          </Fold>
        ) : (
          <Sessions key="" sessions={sessions} outside />
        ),
      )}
    </section>
  );
}

type FoldProps = {
  name: string;
  slot: string;
  look: Place | "project";
  open?: boolean;
  icon?: ReactNode | ((open: boolean) => ReactNode);
  /** What the line says while it is closed. */
  end?: ReactNode;
  children: ReactNode;
};
function Fold({ name, slot, look, open: starts = false, icon, end, children }: FoldProps) {
  const [chosen, setChosen] = usePageSlot(Folds, slot);
  const label = useId();
  const open = chosen ?? starts;
  return (
    <section aria-labelledby={label}>
      <Button aria-expanded={open} className={styles.fold} data-look={look} hierarchy="tertiary" onClick={() => setChosen(!open)}>
        {icon && <span className={styles.icon}>{typeof icon === "function" ? icon(open) : icon}</span>}
        <span id={label} className={styles.name}>
          {name}
        </span>
        {!open && end}
        <span aria-hidden className={styles.chevron}>
          <KeyboardArrowDownIcon />
        </span>
      </Button>
      {open && children}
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
function Sessions({ sessions, outside }: { sessions: RemoteSession[]; outside?: boolean }) {
  const [all, setAll] = useState(false);
  const links = useLinks();
  const shown = useShownSession();
  const { t } = useMessages(messages);
  return (
    <SideNavigation.Root className={outside ? undefined : styles.inProject}>
      <SideNavigation.List>
        {(all ? sessions : sessions.slice(0, SHOWN)).map(({ session, name, attention, touchedAt }) => (
          <SideNavigation.Item key={session}>
            <SideNavigation.Link
              className={styles.session}
              active={session === shown}
              href={links.href({ kind: "workspace", workspace: session as WorkspaceId })}
              title={name}
              iconEnd={<End attention={attention} touchedAt={touchedAt} />}
            >
              <span className={styles.sessionName}>{name || t("unnamed")}</span>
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
