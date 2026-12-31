import { Button, ButtonLink, EmptyState, IconButton, SegmentedControl, Skeleton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { AddIcon, ErrorLine, SearchField, useAction, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { BeadForm, BeadPanel, BeadRow, Choice } from "./bead.tsx";
import styles from "./beads.module.css";
import { Board } from "./board.tsx";
import type { Bead, BeadProject, Snapshot } from "./contract.ts";
import { ViewShown } from "./contract.web.ts";
import { Fold } from "./fold.tsx";
import { Graph } from "./graph.tsx";
import { Live, useLiveChats } from "./live.ts";
import { type Loose, LooseChat } from "./loose-chat.tsx";
import { Mark } from "./mark.tsx";
import { messages } from "./messages.ts";
import { looseChats, looseSection, type Section as SectionName, sectionOf } from "./src/place.ts";
import { type Doing, keyOf, matches, type Placed } from "./use-beads.ts";
import { useChatDrop } from "./workers.tsx";

const GROUPS: readonly SectionName[] = ["you", "working", "stalled", "chats", "ready", "blocked", "later", "done"];
const FOLDED: ReadonlySet<SectionName> = new Set(["blocked", "later", "done"]);
const SHOWN = 10;
const VIEWS = ["list", "board", "graph"] as const;

type Props = Snapshot & {
  readonly plain: Doing;
  readonly project: string;
  readonly onProject?: (project: string) => void;
  readonly here?: SessionId;
  readonly opened: string | undefined;
  readonly onOpened: (bead: Pick<Bead, "project" | "id"> | undefined) => void;
};

export function BeadList({ program, projects, beads, readAt, plain, project: wanted, onProject, here, opened, onOpened }: Props) {
  const { t } = useMessages(messages);
  const [typed, setTyped] = useState("");
  const [adding, setAdding] = useState<Loose | "new">();
  const [chosen, setView] = usePageSlot(ViewShown);
  const view = onProject ? chosen : "list";
  const [releasing, setReleasing] = useState<string>();
  const page = useRef<HTMLDivElement>(null);
  const putting = useAction();
  const chatDrop = useChatDrop((bead, session) => void putting.run((ctx) => plain.assign({ ...bead, session, on: true }, ctx)));
  useSearchKey(page);
  const query = useDeferredValue(typed.trim());
  const live = useLiveChats();
  const freed = useFreed(beads, readAt);
  const placed = useMemo(() => beads.map((bead): Placed => ({ ...bead, section: sectionOf(bead, live, readAt) })), [beads, live, readAt]);

  // The row keeps its place while it is open: in another section it would lose the text that the person types in it.
  const openedBead = placed.find((bead) => keyOf(bead) === opened);
  const heldSection = useMemo(() => openedBead?.section, [opened, openedBead?.group]);
  const sectionIn = (bead: Placed) => (bead === openedBead && heldSection ? heldSection : bead.section);

  if (readAt === 0)
    return (
      <div className={styles.page}>
        <p className={styles.hidden} role="status">
          {t("reading")}
        </p>
        <Skeleton loading style={{ blockSize: "6rem" }} />
      </div>
    );
  if (program !== "ready") return <Install canInstall={program === "missing"} plain={plain} />;
  if (projects.length === 0) return <Empty title={t("noProjects")} />;

  const kept = projects.filter(({ hasBeads }) => hasBeads);
  const bare = projects.filter(({ hasBeads }) => !hasBeads);
  const project = projects.find(({ folder }) => folder === wanted);
  const choice =
    onProject && projects.length > 1 ? (
      <Choice
        label={t("project")}
        onChange={onProject}
        options={[{ value: "", label: t("allProjects") }, ...[...kept, ...bare].map(({ folder, name }) => ({ value: folder, label: name }))]}
        value={project?.folder ?? ""}
      />
    ) : null;
  if (project && !project.hasBeads)
    return (
      <div className={styles.page}>
        {choice ? <header className={styles.head}>{choice}</header> : null}
        <SetUp plain={plain} projects={[project]} />
      </div>
    );
  if (kept.length === 0) return <SetUp plain={plain} projects={bare} />;

  const names = new Map(projects.map(({ folder, name }) => [folder, name]));
  const inProject = project ? placed.filter((bead) => bead.project === project.folder) : placed;
  const found = (bead: Bead) => query === "" || matches(query, bead, names.get(bead.project) ?? "");
  const shown = inProject.filter(found);
  const chats = looseChats(live, beads, project ? [project] : projects).filter(({ name }) => name.toLowerCase().includes(query.toLowerCase()));
  const onOpen = (bead: Pick<Bead, "project" | "id">) => {
    setReleasing(undefined);
    onOpened(keyOf(bead) === opened ? undefined : bead);
  };
  const projectNameOf = (bead: Pick<Bead, "project">) => (project || kept.length === 1 ? undefined : names.get(bead.project));
  const all = { beads: shown, plain, opened, onOpen, projectNameOf };
  const inPanel = view === "list" ? undefined : inProject.find((bead) => keyOf(bead) === opened);
  const content = (
    <div {...chatDrop} className={styles.page} data-view={view} ref={page}>
      <header className={styles.head}>
        {onProject ? (
          <SegmentedControl.Root
            aria-label={t("view")}
            onValueChange={([next]) => {
              // Pressing the selected view again would select none.
              if (next) setView(next);
            }}
            value={[view]}
          >
            {VIEWS.map((it) => (
              <SegmentedControl.Item key={it} value={it}>
                {t(it)}
              </SegmentedControl.Item>
            ))}
          </SegmentedControl.Root>
        ) : null}
        {choice}
        <SearchField autoFocus={false} clearLabel={t("clear")} data={{ "data-beads-search": "" }} onChange={setTyped} placeholder={t("search")} value={typed} />
        <IconButton aria-label={t("add")} disabled={adding !== undefined} hierarchy="tertiary" onClick={() => setAdding("new")} title={t("add")} type="button">
          <AddIcon />
        </IconButton>
      </header>
      <ErrorLine text={putting.error} />
      {adding ? (
        <NewBead
          chat={adding === "new" ? undefined : adding}
          key={adding === "new" ? "" : adding.session}
          onDone={() => setAdding(undefined)}
          plain={plain}
          projects={adding !== "new" ? [adding.project] : project ? [project] : kept}
        />
      ) : null}
      {projects
        .filter((it) => it.problem !== "" && (!project || it === project))
        .map(({ folder, name, problem }) => (
          <ErrorLine key={folder} text={t("cantRead", name, problem)} />
        ))}
      {view === "list" ? (
        <>
          {GROUPS.map((group) => {
            const some = shown.filter((bead) => sectionIn(bead) === group).sort((a, b) => Number(freed.has(keyOf(b))) - Number(freed.has(keyOf(a))));
            const loose = chats.filter((chat) => looseSection(chat) === group);
            return some.length + loose.length === 0 ? null : (
              <Section
                folded={FOLDED.has(group) && query === "" && !some.some((bead) => keyOf(bead) === opened)}
                group={group}
                key={group}
                count={some.length + loose.length}
              >
                {(limit) => [
                  ...some
                    .slice(0, limit)
                    .map((bead) => (
                      <BeadRow
                        bead={bead}
                        here={here}
                        isFreed={freed.has(keyOf(bead))}
                        key={keyOf(bead)}
                        onOpen={onOpen}
                        open={keyOf(bead) === opened}
                        plain={plain}
                        projectName={projectNameOf(bead)}
                      />
                    )),
                  ...loose
                    .slice(0, Math.max(0, limit - some.length))
                    .map((chat) => (
                      <LooseChat
                        as="row"
                        beads={beads}
                        chat={chat}
                        key={chat.session}
                        onMakeBead={setAdding}
                        plain={plain}
                        projectName={projectNameOf({ project: chat.project.folder })}
                      />
                    )),
                ]}
              </Section>
            );
          })}
          {shown.length + chats.length > 0 ? null : query !== "" ? (
            <p className={styles.quiet}>{t("noMatch")}</p>
          ) : adding ? null : (
            <Empty title={t("empty")} />
          )}
        </>
      ) : (
        <div className={styles.view}>
          <div className={styles.viewMain}>
            {view === "board" && shown.length + chats.length === 0 && query !== "" ? (
              <p className={styles.quiet}>{t("noMatch")}</p>
            ) : view === "board" ? (
              <Board
                {...all}
                allBeads={beads}
                chats={chats}
                freed={freed}
                onMakeBead={setAdding}
                onRelease={(bead) => {
                  setReleasing(keyOf(bead));
                  onOpened(bead);
                }}
              />
            ) : (
              <Graph
                beads={inProject}
                found={found}
                freed={freed}
                key={project?.folder}
                onOpen={onOpen}
                opened={opened}
                projectNameOf={projectNameOf}
                query={query}
              />
            )}
          </div>
          {inPanel ? (
            <BeadPanel
              bead={inPanel}
              key={`${opened}${releasing === opened}`}
              onClose={() => onOpened(undefined)}
              onOpen={onOpen}
              plain={plain}
              releasing={releasing === opened}
            />
          ) : null}
        </div>
      )}
    </div>
  );
  return <Live value={live}>{content}</Live>;
}

/** The beads that became ready since the page opened, because what they waited for closed. */
function useFreed(beads: readonly Bead[], readAt: number): ReadonlySet<string> {
  const before = useRef<ReadonlyMap<string, Bead["group"]>>(undefined);
  const [freed, setFreed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (readAt === 0) return;
    const was = before.current;
    before.current = new Map(beads.map((bead) => [keyOf(bead), bead.group]));
    const now = beads.filter((bead) => bead.group === "ready" && was?.get(keyOf(bead)) === "blocked").map(keyOf);
    if (now.length > 0) setFreed((known) => new Set([...known, ...now]));
  }, [beads, readAt]);
  return useMemo(() => new Set(beads.filter((bead) => bead.group === "ready" && freed.has(keyOf(bead))).map(keyOf)), [beads, freed]);
}

type SectionProps = { readonly group: SectionName; readonly count: number; readonly folded: boolean; readonly children: (limit: number) => ReactNode };

function Section({ group, count, folded, children }: SectionProps) {
  const { t } = useMessages(messages);
  const [all, setAll] = useState(false);
  const limit = all ? count : SHOWN;
  const list = (
    <>
      <ul className={styles.list}>{children(limit)}</ul>
      {count > limit ? (
        <button className={styles.more} onClick={() => setAll(true)} type="button">
          {t("showMore", count - limit)}
        </button>
      ) : null}
    </>
  );
  if (folded)
    return (
      <Fold count={count} level={2} mark={<Mark group={group} />} title={t(group)}>
        {list}
      </Fold>
    );
  return (
    <section>
      <h2 className={styles.heading}>
        <Mark group={group} />
        <span>
          {t(group)}
          <span className={styles.count}> {count}</span>
        </span>
      </h2>
      {list}
    </section>
  );
}

type NewBeadProps = {
  readonly projects: readonly BeadProject[];
  /** The chat that gets the bead. */
  readonly chat: Loose | undefined;
  readonly plain: Doing;
  readonly onDone: () => void;
};

function NewBead({ projects, chat, plain, onDone }: NewBeadProps) {
  const { t } = useMessages(messages);
  // Kept when only the second step fails, so that trying again does not make a second bead.
  const made = useRef<string>(undefined);
  const [project, setProject] = useState(projects[0]?.folder ?? "");
  return (
    <BeadForm
      onCancel={onDone}
      onSave={async ({ title, description, type, priority }, ctx) => {
        made.current ??= (await plain.create({ project, title, description, type, priority }, ctx)).id;
        if (chat) await plain.assign({ project, id: made.current, session: chat.session as SessionId, on: true }, ctx);
        onDone();
      }}
      title={chat ? (chat.name || t("chat")).slice(0, 500) : ""}
    >
      {projects.length > 1 ? (
        <Choice label={t("project")} onChange={setProject} options={projects.map(({ folder, name }) => ({ value: folder, label: name }))} value={project} />
      ) : null}
    </BeadForm>
  );
}

export function Empty({ title, about, children }: { readonly title: string; readonly about?: string; readonly children?: ReactNode }) {
  return (
    <EmptyState.Root className={styles.empty}>
      <EmptyState.Body className={styles.emptyBody}>
        <EmptyState.Copy>
          <EmptyState.Title level={2}>{title}</EmptyState.Title>
          {about === undefined ? null : <EmptyState.Description>{about}</EmptyState.Description>}
        </EmptyState.Copy>
        {children}
      </EmptyState.Body>
    </EmptyState.Root>
  );
}

function Install({ canInstall, plain }: { readonly canInstall: boolean; readonly plain: Doing }) {
  const { t } = useMessages(messages);
  const installing = useAction();
  return (
    <Empty about={t(canInstall ? "installAbout" : "unsupportedAbout")} title={t("installTitle")}>
      {canInstall ? (
        <Button onClick={() => void installing.run((ctx) => plain.install({}, ctx))} pending={installing.pending}>
          {t("install")}
        </Button>
      ) : (
        <ButtonLink href="https://github.com/Dicklesworthstone/beads_rust#installation" rel="noreferrer" target="_blank">
          {t("howToInstall")}
        </ButtonLink>
      )}
      <ErrorLine text={installing.error} />
    </Empty>
  );
}

function SetUp({ projects, plain }: { readonly projects: readonly BeadProject[]; readonly plain: Doing }) {
  const { t } = useMessages(messages);
  const making = useAction();
  const [only, ...others] = projects;
  if (only && others.length === 0)
    return (
      <Empty about={t("setUpAbout", only.name)} title={t("setUpTitle")}>
        <Button onClick={() => void making.run((ctx) => plain.setUp({ project: only.folder }, ctx))} pending={making.pending}>
          {t("setUpTitle")}
        </Button>
        <ErrorLine text={making.error} />
      </Empty>
    );
  return (
    <Empty about={t("setUpAbout", t("theProject"))} title={t("setUpTitle")}>
      <ul className={styles.bare}>
        {projects.map((it) => (
          <Bare key={it.folder} plain={plain} project={it} />
        ))}
      </ul>
    </Empty>
  );
}

function Bare({ project: { folder, name }, plain }: { readonly project: BeadProject; readonly plain: Doing }) {
  const { t } = useMessages(messages);
  const making = useAction();
  return (
    <li>
      <span className={styles.name} title={folder}>
        {name}
      </span>
      <Button
        aria-label={`${t("setUp")}: ${name}`}
        density="compact"
        hierarchy="tertiary"
        onClick={() => void making.run((ctx) => plain.setUp({ project: folder }, ctx))}
        pending={making.pending}
        semantic="neutral"
      >
        {t("setUp")}
      </Button>
      <ErrorLine text={making.error} />
    </li>
  );
}

function useSearchKey(page: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
      const field = page.current?.querySelector<HTMLInputElement>("[data-beads-search]");
      if (!field) return;
      event.preventDefault();
      field.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [page]);
}
