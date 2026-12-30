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
import { messages } from "./messages.ts";
import { beads as plugin } from "./plugin.ts";
import { keyOf, LIST, RARELY_MS, useBeads, useOwner } from "./use-beads.ts";

const INFO = ["info"] as const;
const PROJECTS = ["projects"] as const;

/** Where the page is; none until that is known. */
function usePageTarget() {
  const things = useThings(PI_WORKSPACE, { kind: PageKind });
  const top = useWorkspace(PI_WORKSPACE, INFO);
  const thing = things.kind === "ready" ? things.rows[0]?.thing : undefined;
  if (thing === undefined || top.kind !== "ready") return null;
  return { kind: "thing" as const, workspace: top.held.data.info.workspace, thing };
}

const IN_CODING = { kind: "app" as const, app: CodingApp, piece: [] };

/** In the command menu, for who has no beads yet and so no link. */
export const OpenBeads: Command = { id: plugin.id("open"), title: messages.message("commandOpen"), icon: TaskAltIcon };

export function BeadsCommand() {
  const owner = useOwner();
  const links = useLinks();
  const target = usePageTarget();
  useCommand(OpenBeads, owner && target ? () => links.open(target, IN_CODING) : undefined);
  return null;
}

/** In the sidebar: the way to the page, for who may see it. */
export function BeadsLink() {
  return useOwner() ? <Link /> : null;
}

function Link() {
  const { t } = useMessages(messages);
  const route = useRoute();
  const links = useLinks();
  const target = usePageTarget();
  const { hold } = useBeads(PROJECTS, RARELY_MS);
  const hasBeads = hold.kind === "ready" && hold.held.data.projects.some((it) => it.hasBeads);
  if (!target) return null;
  const { thing } = target;
  const href = links.href(target, IN_CODING);
  const here = (route.kind === "target" || route.kind === "at") && route.target.kind === "thing" && route.target.thing === thing;
  // Who keeps no beads is not bothered with them.
  if (!here && !hasBeads) return null;
  return (
    <ButtonLink aria-current={here ? "page" : undefined} className={styles.railLink} hierarchy="tertiary" href={href} iconStart={<TaskAltIcon />}>
      {t("title")}
    </ButtonLink>
  );
}

/** Marks the page's own row among Pi's things, which the link above makes a second one; the styles hide it. */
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
