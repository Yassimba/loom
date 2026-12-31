import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { Freed, type ViewProps } from "./bead.tsx";
import styles from "./beads.module.css";
import type { Bead } from "./contract.ts";
import { type Loose, LooseChat } from "./loose-chat.tsx";
import { Mark } from "./mark.tsx";
import { messages } from "./messages.ts";
import { moveOf } from "./src/moves.ts";
import { looseSection, type Section } from "./src/place.ts";
import { keyOf } from "./use-beads.ts";
import { takesChats, Workers } from "./workers.tsx";

const COLUMNS: readonly Section[] = ["you", "ready", "working", "stalled", "chats", "blocked", "later", "done"];
const RARE: ReadonlySet<Section> = new Set(["you", "stalled", "chats", "later"]);

type Props = ViewProps & {
  readonly chats: readonly Loose[];
  /** All beads, for the picker of a chat. */
  readonly allBeads: readonly Bead[];
  readonly onMakeBead: (chat: Loose) => void;
  readonly freed: ReadonlySet<string>;
  readonly onRelease: (bead: Bead) => void;
};

export function Board({ beads, allBeads, chats, freed, plain, opened, onOpen, onRelease, onMakeBead, projectNameOf }: Props) {
  const { t } = useMessages(messages);
  const [dragged, setDragged] = useState<Bead>();
  const [over, setOver] = useState<Section>();
  const [moving, setMoving] = useState("");
  const act = useAction();
  const drop = (bead: Bead, to: Section) => {
    const move = moveOf(bead.group, to);
    if (move === undefined || act.pending) return;
    if (move === "release") return onRelease(bead);
    const one = { project: bead.project, id: bead.id };
    setMoving(keyOf(bead));
    void act
      .run(async (ctx) => {
        if (move === "start") await plain.start({ ...one, session: null }, ctx);
        else await plain[move](one, ctx);
      })
      .finally(() => setMoving(""));
  };
  return (
    <>
      <ErrorLine text={act.error} />
      <div className={styles.board}>
        {COLUMNS.map((group) => {
          const cards = beads.filter((bead) => bead.section === group);
          const loose = chats.filter((chat) => looseSection(chat) === group);
          if (cards.length + loose.length === 0 && RARE.has(group)) return null;
          const move = dragged && moveOf(dragged.group, group);
          return (
            <section
              aria-label={t(group)}
              className={styles.column}
              data-column={group}
              data-drop={move ? (over === group ? "over" : "can") : undefined}
              key={group}
              onDragLeave={(event) => {
                // This event also fires when the pointer moves onto a card inside the column.
                if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(undefined);
              }}
              onDragOver={(event) => {
                if (!move) return;
                event.preventDefault();
                setOver(group);
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragged) drop(dragged, group);
                setDragged(undefined);
                setOver(undefined);
              }}
            >
              <h2 className={styles.heading}>
                <Mark group={group} />
                <span>
                  {t(group)}
                  <span className={styles.count}> {cards.length + loose.length}</span>
                </span>
              </h2>
              {move === "start" ? <p className={styles.hint}>{t("dropStart")}</p> : null}
              <ul className={styles.cards}>
                {cards.map((bead) => {
                  const key = keyOf(bead);
                  return (
                    <li
                      className={styles.card}
                      {...takesChats(bead)}
                      data-bead={bead.id}
                      data-moving={key === moving ? "" : undefined}
                      data-opened={key === opened ? "" : undefined}
                      draggable={bead.group !== "blocked"}
                      key={key}
                      onDragEnd={() => {
                        setDragged(undefined);
                        setOver(undefined);
                      }}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", `${bead.id} ${bead.title}`);
                        setDragged(bead);
                      }}
                    >
                      <button aria-pressed={key === opened} className={styles.cardOpen} onClick={() => onOpen(bead)} title={bead.title} type="button">
                        {bead.title}
                      </button>
                      <div className={styles.cardFoot}>
                        {freed.has(key) ? <Freed /> : null}
                        <Workers bead={bead} names="one" />
                        {projectNameOf(bead) ? <span className={styles.about}>{projectNameOf(bead)}</span> : null}
                      </div>
                    </li>
                  );
                })}
                {loose.map((chat) => (
                  <LooseChat
                    as="card"
                    beads={allBeads}
                    chat={chat}
                    key={chat.session}
                    onMakeBead={onMakeBead}
                    plain={plain}
                    projectName={projectNameOf({ project: chat.project.folder })}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
