import { ButtonLink } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
  type Command,
  ErrorLine,
  TaskAltIcon,
  useCommand,
  useLinks,
  useMe,
  useMessages,
  usePageSlot,
  useThings,
  useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import styles from "./beads.module.css";
import { PageKind } from "./contract.ts";
import { ProjectShown } from "./contract.web.ts";
import { BeadList } from "./list.tsx";
import { useLiveChats } from "./live.ts";
import { messages } from "./messages.ts";
import { beads as plugin } from "./plugin.ts";
import { needsYou } from "./src/place.ts";
import { keyOf, LIST, RARELY_MS, useBeads, useOwner } from "./use-beads.ts";

const INFO = ["info"] as const;
const COUNTED = ["projects", "beads", "readAt"] as const;

function usePageTarget() {
  const things = useThings(PI_WORKSPACE, { kind: PageKind });
  const top = useWorkspace(PI_WORKSPACE, INFO);
  const thing = things.kind === "ready" ? things.rows[0]?.thing : undefined;
  if (thing === undefined || top.kind !== "ready") return null;
  return { kind: "thing" as const, workspace: top.held.data.info.workspace, thing };
}

const IN_CODING = { kind: "app" as const, app: CodingApp, piece: [] };

export const OpenBeads: Command = { id: plugin.id("open"), title: messages.message("commandOpen"), icon: TaskAltIcon };

export function BeadsCommand() {
  const owner = useOwner();
  const links = useLinks();
  const target = usePageTarget();
  useCommand(OpenBeads, owner && target ? () => links.open(target, IN_CODING) : undefined);
  return null;
}

export function BeadsLink() {
  return useOwner() ? <Link /> : null;
}

function Link() {
  const { t } = useMessages(messages);
  const route = useRoute();
  const links = useLinks();
  const target = usePageTarget();
  const { hold } = useBeads(COUNTED, RARELY_MS);
  const live = useLiveChats();
  const data = hold.kind === "ready" ? hold.held.data : undefined;
  const hasBeads = data?.projects.some((it) => it.hasBeads);
  const count = data ? needsYou(data.beads, live, data.projects, data.readAt) : 0;
  if (!target) return null;
  const { thing } = target;
  const href = links.href(target, IN_CODING);
  const here = (route.kind === "target" || route.kind === "at") && route.target.kind === "thing" && route.target.thing === thing;
  if (!here && !hasBeads) return null;
  return (
    <ButtonLink aria-current={here ? "page" : undefined} className={styles.railLink} hierarchy="tertiary" href={href} iconStart={<TaskAltIcon />}>
      {t("title")}
      {count > 0 ? (
        <span className={styles.badge} title={t("needYou", count)}>
          <span aria-hidden="true">{count}</span>
          <span className={styles.hidden}>{t("needYou", count)}</span>
        </span>
      ) : null}
    </ButtonLink>
  );
}

export function OwnRow() {
  return <span data-beads-own-row="" />;
}

export function BeadsPage() {
  const { t } = useMessages(messages);
  const me = useMe();
  const owner = useOwner();
  if (me === undefined) return null;
  return owner ? <All /> : <p className={styles.quiet}>{t("mayNot")}</p>;
}

function All() {
  const { t } = useMessages(messages);
  const { hold, error } = useBeads(LIST);
  const [project, setProject] = usePageSlot(ProjectShown);
  const [opened, setOpened] = useState<string>();
  if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
  if (hold.kind !== "ready" || !hold.held.plain) return null;
  return (
    <>
      <h1 className={styles.hidden}>{t("title")}</h1>
      <ErrorLine text={error} />
      <BeadList
        {...hold.held.data}
        onOpened={(bead) => setOpened(bead && keyOf(bead))}
        onProject={setProject}
        opened={opened}
        plain={hold.held.plain}
        project={project}
      />
    </>
  );
}
