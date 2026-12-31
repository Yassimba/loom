import { Button } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, Popover, SearchField, useAction, useLinks, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { BeadForm } from "./bead.tsx";
import styles from "./beads.module.css";
import type { Bead, BeadProject } from "./contract.ts";
import { messages } from "./messages.ts";
import { closest, type LiveChat } from "./src/place.ts";
import { type Doing, keyOf, matches } from "./use-beads.ts";
import { ChatStatus } from "./workers.tsx";

const OFFERED = 8;

export type Loose = LiveChat & { readonly project: BeadProject };
type Props = {
  readonly chat: Loose;
  /** All beads, also those that the search leaves out. */
  readonly beads: readonly Bead[];
  readonly plain: Doing;
  readonly projectName: string | undefined;
  readonly as: "row" | "card";
};

/** A chat that works without a bead, or needs the person. */
export function LooseChat({ chat, beads, plain, projectName, as }: Props) {
  const { t } = useMessages(messages);
  const links = useLinks();
  const [making, setMaking] = useState(false);
  const linking = useAction();
  const session = chat.session as SessionId;
  const { folder } = chat.project;
  const name = chat.name || t("chat");
  const link = (id: string) => linking.run((ctx) => plain.assign({ project: folder, id, session, on: true }, ctx));
  const isRow = as === "row";
  const open = (
    <a
      className={isRow ? styles.open : styles.cardOpen}
      draggable={false}
      href={links.href({ kind: "workspace", workspace: chat.session as WorkspaceId })}
      title={name}
    >
      {isRow ? <span className={styles.title}>{name}</span> : name}
    </a>
  );
  const about = projectName ? <span className={styles.about}>{projectName}</span> : null;
  const actions = (
    <span className={styles.chatActions}>
      <LinkTo beads={beads.filter((bead) => bead.project === folder && bead.group !== "done")} name={name} onPick={link} pending={linking.pending} />
      <Button density="compact" hierarchy="tertiary" onClick={() => setMaking(true)}>
        {t("makeBead")}
      </Button>
    </span>
  );
  return (
    <li className={isRow ? styles.item : styles.card} data-loose-chat={chat.session}>
      {making ? (
        <BeadForm
          onCancel={() => setMaking(false)}
          onSave={async ({ title, description, type, priority }, ctx) => {
            const { id } = await plain.create({ project: folder, title, description, type, priority }, ctx);
            await plain.assign({ project: folder, id, session, on: true }, ctx);
          }}
          title={name.slice(0, 500)}
        />
      ) : isRow ? (
        <div className={styles.row}>
          {open}
          <ChatStatus session={session} status={chat.status} />
          {about}
          {actions}
        </div>
      ) : (
        <>
          {open}
          {about}
          <ChatStatus session={session} status={chat.status} />
          {actions}
        </>
      )}
      <ErrorLine text={linking.error} />
    </li>
  );
}

type LinkToProps = {
  readonly beads: readonly Bead[];
  readonly name: string;
  readonly onPick: (id: string) => Promise<unknown>;
  readonly pending: boolean;
};

function LinkTo({ beads, name, onPick, pending }: LinkToProps) {
  const { t } = useMessages(messages);
  const popup = usePopup();
  const [typed, setTyped] = useState("");
  const query = typed.trim();
  const offered = closest(
    name,
    beads.filter((bead) => matches(query, bead, "")),
  ).slice(0, OFFERED);
  return (
    <Popover.Root popup={popup}>
      <Popover.Trigger
        render={
          <Button density="compact" hierarchy="tertiary" pending={pending} title={t("linkAbout")}>
            {t("link")}
          </Button>
        }
      />
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={6}>
          <Popover.Popup aria-label={t("linkAbout")} className={styles.picker} data-link-picker="">
            <SearchField clearLabel={t("clear")} onChange={setTyped} placeholder={t("search")} value={typed} />
            {offered.length === 0 ? <p className={styles.quiet}>{t("noMatch")}</p> : null}
            <ul className={styles.bare}>
              {offered.map((bead) => (
                <li key={keyOf(bead)}>
                  <button
                    className={styles.pick}
                    onClick={() => {
                      popup.onOpenChange(false);
                      void onPick(bead.id);
                    }}
                    title={bead.title}
                    type="button"
                  >
                    {bead.title}
                  </button>
                </li>
              ))}
            </ul>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
