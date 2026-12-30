import { IconButton, Meter, Skeleton } from "@earendil-works/elanor-react";
import type { MessagesOf, SessionId, Translator } from "@earendil-works/pi-roam/v1";
import { DockToRightIcon, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useId, useState } from "react";
import { genuiExtension } from "../genui/contract.web.ts";
import { Bead, BeadList, BeadPicker, BeadProgress } from "./card-parts.ts";
import styles from "./cards.module.css";
import { useProjectOf } from "./chat.tsx";
import type { Bead as BeadData, Detail, Group } from "./contract.ts";
import { BeadsPaneToken } from "./contract.web.ts";
import { Mark } from "./mark.tsx";
import { messages } from "./messages.ts";
import { byNeed, type Doing, POLL_MS, useBeads, useOwner } from "./use-beads.ts";
import { Workers } from "./workers.tsx";

const READ = ["program", "projects", "beads", "readAt"] as const;
const SHOWN = 5;

export const cardParts = genuiExtension((genui) => {
  genui.registerRenderer(Bead, ({ parameters: { id }, session }) => (
    <Project session={session}>
      {(project) => (
        <One id={id} project={project}>
          {(bead) => <Line bead={bead} isAlone project={project} />}
        </One>
      )}
    </Project>
  ));
  genui.registerRenderer(BeadList, ({ parameters: { at, limit }, session }) => (
    <Project session={session}>{(project) => <All at={at} limit={limit ?? SHOWN} project={project} />}</Project>
  ));
  genui.registerRenderer(BeadProgress, ({ parameters: { epic }, session }) => (
    <Project session={session}>{(project) => <Progress id={epic} project={project} />}</Project>
  ));
  genui.registerRenderer(BeadPicker, ({ parameters: { ids, picked }, session, set }) => (
    <Project session={session}>{(project) => <Picker ids={ids} onPick={(id) => set("picked", id)} picked={picked} project={project} />}</Project>
  ));
});

type InProject = { readonly folder: string; readonly beads: readonly BeadData[]; readonly plain: Doing };

function Project(props: { readonly session: SessionId; readonly children: (project: InProject) => ReactNode }) {
  const { t } = useMessages(messages);
  return useOwner() ? <OwnProject {...props} /> : <Quiet>{t("mayNot")}</Quiet>;
}

function OwnProject({ session, children }: Parameters<typeof Project>[0]) {
  const { t } = useMessages(messages);
  const { hold } = useBeads(READ, POLL_MS, "shared");
  const data = hold.kind === "ready" ? hold.held.data : undefined;
  const plain = hold.kind === "ready" ? hold.held.plain : undefined;
  const project = useProjectOf(session, data?.projects ?? []);
  if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
  if (!data || !plain || data.readAt === 0) return <Loading />;
  if (data.program !== "ready") return <Quiet>{t("cardNoBr")}</Quiet>;
  if (!project) return <Quiet>{t("notAProject")}</Quiet>;
  if (project.problem) return <ErrorLine text={t("cantRead", project.name, project.problem)} />;
  return children({ folder: project.folder, beads: data.beads.filter((bead) => bead.project === project.folder), plain });
}

type OneProps = { readonly id: string; readonly project: InProject; readonly children: (bead: BeadData) => ReactNode };

function One({ id, project, children }: OneProps) {
  const known = project.beads.find((bead) => bead.id === id);
  return known ? (
    children(known)
  ) : (
    <Older id={id} project={project}>
      {children}
    </Older>
  );
}

function Older({ id, project: { folder, plain }, children }: OneProps) {
  const [detail, setDetail] = useState<Detail>();
  const { run, error } = useAction();
  useEffect(() => {
    void run(async (ctx) => {
      const found = await plain.show({ project: folder, id }, ctx);
      if (found.status !== "closed") await plain.refresh({}, ctx);
      setDetail(found);
    });
  }, [run, plain, folder, id]);
  if (error) return <Quiet>{error}</Quiet>;
  return detail ? children(closedBead(folder, id, detail.title)) : <Loading />;
}

const closedBead = (project: string, id: string, title: string): BeadData => ({
  id,
  project,
  title,
  type: "task",
  priority: 2,
  status: "closed",
  assignee: "",
  sessions: [],
  labels: [],
  blockedBy: [],
  group: "done",
  updatedAt: "",
});

type LineProps = {
  readonly bead: BeadData;
  readonly project: InProject;
  readonly isAlone?: boolean;
  readonly isChoice?: boolean;
  readonly under?: Group | undefined;
};

function Line({ bead, project, isAlone = false, isChoice = false, under }: LineProps) {
  const { t } = useMessages(messages);
  const side = useSessionSide();
  const { id, title, group, priority } = bead;
  const facts = [stateOf(bead, project, t), ...(priority < 2 && group !== "done" ? [t(priority === 0 ? "p0" : "p1")] : []), id].join(" · ");
  const isNews = isAlone || (group === "you" && under !== "you") || (isChoice && group !== "ready");
  const canOpen = !isChoice && side !== undefined && project.beads.includes(bead);
  const words = (
    <>
      {title}
      <span className={styles.hidden}> ({facts})</span>
    </>
  );
  return (
    <div className={styles.line} data-card-bead={id} data-group={group} title={facts}>
      {isChoice ? null : <Mark group={group} />}
      <div className={styles.words}>
        {canOpen ? (
          <button className={styles.open} onClick={() => side.open(BeadsPaneToken, id)} type="button">
            {words}
          </button>
        ) : (
          <span className={styles.title}>{words}</span>
        )}
        {isNews ? (
          <span aria-hidden="true" className={styles.word}>
            {t(group)}
          </span>
        ) : null}
      </div>
      <Workers bead={bead} names="none" />
    </div>
  );
}

type T = Translator<typeof messages.namespace, MessagesOf<typeof messages>>;

function stateOf({ group, blockedBy }: BeadData, { beads }: InProject, t: T): string {
  if (group !== "blocked" || blockedBy.length === 0) return t(group);
  const [first] = blockedBy;
  return blockedBy.length > 1 ? t("waitsForMany", blockedBy.length) : t("waitsFor", beads.find(({ id }) => id === first)?.title ?? first ?? "");
}

type LinesProps = Pick<LineProps, "project" | "under"> & { readonly beads: readonly BeadData[]; readonly limit: number };

function Lines({ beads, limit, project, under }: LinesProps) {
  const { t } = useMessages(messages);
  const [isWhole, setWhole] = useState(false);
  const more = isWhole ? 0 : beads.length - limit;
  return (
    <>
      <ul className={styles.lines}>
        {(more > 0 ? beads.slice(0, limit) : beads).map((bead) => (
          <li key={bead.id}>
            <Line bead={bead} project={project} under={under} />
          </li>
        ))}
      </ul>
      {more > 0 ? (
        <button className={styles.more} onClick={() => setWhole(true)} type="button">
          {t("showMore", more)}
        </button>
      ) : null}
    </>
  );
}

function All({ at, limit, project }: { readonly at: Group; readonly limit: number; readonly project: InProject }) {
  const { t } = useMessages(messages);
  const beads = project.beads.filter(({ group }) => group === at);
  return (
    <section className={styles.group} data-card-beads={at}>
      <Head title={t(at)} />
      {beads.length === 0 ? <Quiet>{t("noneNow")}</Quiet> : <Lines beads={beads} limit={limit} project={project} under={at} />}
    </section>
  );
}

function Progress({ id, project }: { readonly id: string; readonly project: InProject }) {
  const { t } = useMessages(messages);
  const { folder, plain, beads } = project;
  const [epic, setEpic] = useState<Detail>();
  const { run, error } = useAction();
  const changed = beads.map(({ id, updatedAt }) => id + updatedAt).join();
  useEffect(() => {
    void run(async (ctx) => setEpic(await plain.show({ project: folder, id }, ctx)));
  }, [run, plain, folder, id, changed]);
  if (!epic) return error ? <ErrorLine text={error} /> : <Loading />;
  const parts = epic.children;
  const done = parts.filter(({ status }) => status === "closed").length;
  const left = parts.flatMap((part) => beads.filter((bead) => bead.id === part.id && bead.group !== "done")).sort(byNeed);
  return (
    <section className={styles.group} data-card-progress={id}>
      <Head count={parts.length === 0 ? undefined : t("partsOf", done, parts.length)} title={epic.title} />
      {parts.length === 0 ? (
        <Quiet>{t("noParts")}</Quiet>
      ) : (
        <Meter.Root aria-label={epic.title} aria-valuetext={t("partsDone", done, parts.length)} max={parts.length} value={done}>
          <Meter.Track className={styles.track}>
            <Meter.Indicator />
          </Meter.Track>
        </Meter.Root>
      )}
      {left.length === 0 ? null : <Lines beads={left} limit={SHOWN} project={project} />}
    </section>
  );
}

type PickerProps = {
  readonly ids: readonly string[];
  readonly picked: string | undefined;
  readonly onPick: (id: string) => void;
  readonly project: InProject;
};

function Picker({ ids, picked, onPick, project }: PickerProps) {
  const { t } = useMessages(messages);
  const side = useSessionSide();
  const name = useId();
  return (
    <fieldset className={styles.lines}>
      <legend className={styles.hidden}>{t("pick")}</legend>
      {[...new Set(ids)].map((id) => (
        <One id={id} key={id} project={project}>
          {(bead) => (
            <div className={styles.choice}>
              <label className={styles.pick}>
                <input checked={picked === id} name={name} onChange={() => onPick(id)} type="radio" value={id} />
                <Line bead={bead} isChoice project={project} />
              </label>
              {side && project.beads.includes(bead) ? (
                <IconButton
                  aria-label={t("openBeside", bead.title)}
                  density="compact"
                  hierarchy="tertiary"
                  onClick={() => side.open(BeadsPaneToken, id)}
                  semantic="neutral"
                  title={t("openBeside", bead.title)}
                  type="button"
                >
                  <DockToRightIcon />
                </IconButton>
              ) : null}
            </div>
          )}
        </One>
      ))}
    </fieldset>
  );
}

function Head({ title, count }: { readonly title: string; readonly count?: string | undefined }) {
  return (
    <div className={styles.head}>
      <h3>{title}</h3>
      {count === undefined ? null : <span>{count}</span>}
    </div>
  );
}

const Quiet = ({ children }: { readonly children: ReactNode }) => <p className={styles.quiet}>{children}</p>;
const Loading = () => <Skeleton loading style={{ blockSize: "1.5rem", inlineSize: "100%" }} />;
