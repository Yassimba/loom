import { Button, SideNavigation } from "@earendil-works/elanor-react";
import { bool, nullable, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { messages as sessionMessages } from "@earendil-works/pi-roam/v1/sessions";
import { FolderIcon, FolderOpenIcon, KeyboardArrowDownIcon, plugin, useLinks, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { markOf, SessionMark, type SessionStatus, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useId, useState } from "react";
import type { RemoteSession, SharedPi } from "./contract.ts";
import { messages } from "./messages.ts";
import { sharedPis as shared } from "./plugin.ts";
import styles from "./shared-pis.module.css";
import { useSharedPis } from "./use-shared.ts";

/** What the person opened or closed, kept on this device; `null`: as it starts. */
const Folds = plugin(shared.name).pageSlot<boolean | null>("fold", { initial: null, stored: { version: 1, schema: nullable(bool()) } });

/** The people who share their Pi with you, each a fold of their projects. Nothing for anyone but the owner. */
export function SharedPisSection() {
  const pis = useSharedPis();
  if (!pis?.length) return null;
  return (
    <div className={styles.section}>
      {pis.map((pi) => (
        <Owner key={pi.pi} pi={pi} />
      ))}
    </div>
  );
}

function Owner({ pi }: { pi: SharedPi }) {
  const { t } = useMessages(messages);
  const projects = Map.groupBy(pi.sessions, ({ project }) => project?.id);
  const working = pi.sessions.some(({ attention }) => attention === "working");
  // The last known sessions stay while a connection comes back.
  const note = pi.status !== "online" ? t(pi.status) : pi.sessions.length ? undefined : t("nothing");
  return (
    <Fold name={t("projectsOf", pi.owner)} slot={pi.pi} away={pi.status !== "online"} end={working && <Mark status="working" />}>
      {note && <p className={styles.note}>{note}</p>}
      {[...projects].map(([id, sessions]) =>
        id ? (
          <Fold key={id} name={sessions[0]?.project?.name ?? ""} slot={`${pi.pi}:${id}`} open inner>
            <Sessions sessions={sessions} />
          </Fold>
        ) : (
          <Sessions key="" sessions={sessions} outside />
        ),
      )}
    </Fold>
  );
}

type FoldProps = { name: string; slot: string; open?: boolean; inner?: boolean; away?: boolean; end?: ReactNode; children: ReactNode };
function Fold({ name, slot, open: starts = false, inner = false, away = false, end, children }: FoldProps) {
  const [chosen, setChosen] = usePageSlot(Folds, slot);
  const label = useId();
  const open = chosen ?? starts;
  return (
    <section aria-labelledby={label} className={inner ? styles.project : styles.owner}>
      <Button aria-expanded={open} className={styles.fold} data-away={away || undefined} hierarchy="tertiary" onClick={() => setChosen(!open)}>
        {inner && <span className={styles.folder}>{open ? <FolderOpenIcon /> : <FolderIcon />}</span>}
        <span id={label} className={styles.name}>
          {name}
        </span>
        {!open && end}
        <span aria-hidden className={styles.chevron}>
          <KeyboardArrowDownIcon />
        </span>
      </Button>
      {open && <div className={inner ? undefined : styles.content}>{children}</div>}
    </section>
  );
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
  const route = useRoute();
  const shown = route.kind === "target" || route.kind === "at" ? route.target.workspace : undefined;
  const { t } = useMessages(messages);
  return (
    <SideNavigation.Root className={outside ? styles.outside : styles.sessions}>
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
