import type { FolderPath, SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { ErrorLine, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type SourceProps, useMentionSearch } from "@earendil-works/pi-roam/v1/web/mentions";
import { type ComposerButtonProps, type SidePartProps, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useLayoutEffect } from "react";
import styles from "./beads.module.css";
import type { Bead, BeadProject } from "./contract.ts";
import { BeadsPaneToken } from "./contract.web.ts";
import { BeadList, Empty } from "./list.tsx";
import { Mark } from "./mark.tsx";
import { type BeadSubject, labelOf } from "./mention.ts";
import { messages } from "./messages.ts";
import { byNeed, keyOf, LIST, useBeads, useOwner } from "./use-beads.ts";

const INFO = ["info"] as const;
const BEADS = ["beads"] as const;
const FINDS = ["machine", "projects", "beads"] as const;
const FOUND = 20;

export function useProjectOf(session: SessionId, projects: readonly BeadProject[]): BeadProject | undefined {
  const own = useWorkspace(session, INFO);
  const parent = own.kind === "ready" ? own.held.data.info.parent : null;
  return parent ? projects.find(({ workspaces }) => workspaces.includes(parent)) : undefined;
}

export function BeadsPane(props: SidePartProps<string | undefined>) {
  const { t } = useMessages(messages);
  return useOwner() ? <Pane {...props} /> : <p className={styles.quiet}>{t("mayNot")}</p>;
}

function Pane({ session, route }: SidePartProps<string | undefined>) {
  const { t } = useMessages(messages);
  const { hold, error } = useBeads(LIST);
  const data = hold.kind === "ready" ? hold.held.data : undefined;
  const project = useProjectOf(session, data?.projects ?? []);
  if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
  if (hold.kind !== "ready" || !data || !hold.held.plain) return null;
  if (data.readAt > 0 && data.program === "ready" && !project) return <Empty title={t("notAProject")} />;
  return (
    <div className={styles.pane}>
      <ErrorLine text={error} />
      <BeadList
        {...data}
        here={session}
        onOpened={(bead) => route.go(bead?.id)}
        opened={project && route.value ? keyOf({ project: project.folder, id: route.value }) : undefined}
        plain={hold.held.plain}
        project={project?.folder ?? ""}
      />
    </div>
  );
}

export function ChatBead({ where: { session } }: ComposerButtonProps) {
  return useOwner() && session !== undefined ? <ChatBeads session={session} /> : null;
}

function ChatBeads({ session }: { readonly session: SessionId }) {
  const { t } = useMessages(messages);
  const { hold } = useBeads(BEADS);
  const side = useSessionSide();
  const beads = hold.kind === "ready" ? hold.held.data.beads.filter((bead) => bead.sessions.includes(session) && bead.group !== "done") : [];
  const [first, ...others] = beads.sort(byNeed);
  if (!first) return null;
  const all = [first, ...others].map(({ id, title, group }) => `${labelOf(id, title)} · ${t(group)}`).join("\n");
  return (
    <button className={styles.chip} data-chat-bead={first.id} onClick={() => side?.open(BeadsPaneToken, first.id)} title={all} type="button">
      <Mark group={first.group} />
      <span>{first.title}</span>
      {others.length > 0 ? <small>+{others.length}</small> : null}
    </button>
  );
}

type Source = SourceProps<BeadSubject>;

export function BeadSource(props: Source) {
  const owner = useOwner();
  const { base, where, query, report } = props;
  const { session } = where;
  const offers = owner && base && session !== undefined;
  useLayoutEffect(() => {
    if (!offers) report({ query, items: [], done: true });
  }, [offers, query, report]);
  return offers ? <Searching {...props} session={session} /> : null;
}

function Searching({ session, ...props }: Source & { readonly session: SessionId }) {
  const { hold } = useBeads(FINDS);
  const data = hold.kind === "ready" ? hold.held.data : undefined;
  const folder = useProjectOf(session, data?.projects ?? [])?.folder;
  const beads = data?.beads;
  const machine = data?.machine ?? "";
  const search = useCallback(
    async (query: string) =>
      (beads ?? [])
        .filter(({ project }) => project === folder)
        .map((bead) => ({ bead, score: scoreOf(query, bead) }))
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, FOUND)
        .map(({ bead: { id, title, project }, score }) => ({
          key: id,
          subject: { machine: machine as MachineId, folder: project as FolderPath, id },
          label: labelOf(id, title),
          score,
        })),
    [beads, folder, machine],
  );
  useMentionSearch(props, search);
  return null;
}

const scoreOf = (query: string, { id, title, group }: Bead) => Math.max(rankLabel(query, title), rankLabel(query, id)) / (group === "done" ? 2 : 1);
