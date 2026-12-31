import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { AddIcon, ErrorLine, Popover, SearchField, useAction, useLinks, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { WORDS } from "../whiteboard/asking.ts";
import { messages as statusMessages } from "../whiteboard/messages.ts";
import styles from "./beads.module.css";
import type { Bead, BeadProject } from "./contract.ts";
import { messages } from "./messages.ts";
import { closest, type LiveChat } from "./src/place.ts";
import { type Doing, keyOf, matches } from "./use-beads.ts";
import { Marker } from "./workers.tsx";

const OFFERED = 8;

export type Loose = LiveChat & { readonly project: BeadProject };
type Props = {
  readonly chat: Loose;
  /** All beads, also those that the search leaves out. */
  readonly beads: readonly Bead[];
  readonly plain: Doing;
  readonly projectName: string | undefined;
  readonly as: "row" | "card";
  readonly onMakeBead: (chat: Loose) => void;
};

/** A chat that works without a bead, or needs the person. */
export function LooseChat({ chat, beads, plain, projectName, as, onMakeBead }: Props) {
  const { t } = useMessages(messages);
  const { t: words } = useMessages(statusMessages);
  const links = useLinks();
  const linking = useAction();
  const session = chat.session as SessionId;
  const { folder } = chat.project;
  const name = chat.name || t("chat");
  const link = (id: string) => linking.run((ctx) => plain.assign({ project: folder, id, session, on: true }, ctx));
  const about = chat.status === "quiet" ? name : `${name} (${words(WORDS[chat.status])})`;
  const isRow = as === "row";
  const open = (
    <a
      aria-label={about}
      className={isRow ? styles.open : styles.cardOpen}
      draggable={false}
      href={links.href({ kind: "workspace", workspace: chat.session as WorkspaceId })}
      title={about}
    >
      {isRow ? <span className={styles.title}>{name}</span> : name}
    </a>
  );
  const project = projectName ? <span className={styles.about}>{projectName}</span> : null;
  const marker = (
    <span className={styles.workers}>
      <Marker name={name} state={chat.status} />
    </span>
  );
  const add = (
    <AddTo
      beads={beads.filter((bead) => bead.project === folder && bead.group !== "done")}
      name={name}
      onMakeBead={() => onMakeBead(chat)}
      onPick={link}
      pending={linking.pending}
    />
  );
  return (
    <li className={isRow ? styles.item : styles.card} data-loose-chat={chat.session}>
      {isRow ? (
        <div className={styles.row}>
          {open}
          {add}
          {marker}
          {project}
        </div>
      ) : (
        <>
          {open}
          <div className={styles.cardFoot}>
            {marker}
            {project}
            {add}
          </div>
        </>
      )}
      <ErrorLine text={linking.error} />
    </li>
  );
}

type AddToProps = {
  readonly beads: readonly Bead[];
  readonly name: string;
  readonly onPick: (id: string) => Promise<unknown>;
  readonly onMakeBead: () => void;
  readonly pending: boolean;
};

function AddTo({ beads, name, onPick, onMakeBead, pending }: AddToProps) {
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
          <IconButton
            aria-label={t("addTo", name)}
            className={styles.addTo}
            density="compact"
            disabled={pending}
            hierarchy="tertiary"
            semantic="neutral"
            title={t("addTo", name)}
            type="button"
          >
            <AddIcon />
          </IconButton>
        }
      />
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={6}>
          <Popover.Popup aria-label={t("addTo", name)} className={styles.picker} data-link-picker="">
            <SearchField clearLabel={t("clear")} onChange={setTyped} placeholder={t("search")} value={typed} />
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
              <li>
                <button
                  className={styles.pick}
                  data-new-bead=""
                  onClick={() => {
                    popup.onOpenChange(false);
                    onMakeBead();
                  }}
                  type="button"
                >
                  <AddIcon />
                  {t("add")}
                </button>
              </li>
            </ul>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
