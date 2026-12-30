// The beads as cards in columns. To drag one does what its buttons do.
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { About, Chat, type ViewProps } from "./bead.tsx";
import styles from "./beads.module.css";
import type { Bead, Group } from "./contract.ts";
import { messages } from "./messages.ts";
import { moveOf } from "./src/moves.ts";
import { keyOf } from "./use-beads.ts";

const COLUMNS: readonly Group[] = ["you", "ready", "working", "blocked", "later", "done"];
/** They show only when there is something in them. */
const RARE: ReadonlySet<Group> = new Set(["you", "later"]);
const HINTS = { start: "dropStart", release: "release", close: "close", reopen: "reopen" } as const;

type Props = ViewProps & {
  /** Asks in the panel of the bead before it is taken from who works on it. */
  readonly onRelease: (bead: Bead) => void;
};

export function Board({ beads, plain, opened, onOpen, onRelease, titleOf, projectNameOf }: Props) {
  const { t } = useMessages(messages);
  const [dragged, setDragged] = useState<Bead>();
  const [over, setOver] = useState<Group>();
  /** The one that is on its way to another column. */
  const [moving, setMoving] = useState("");
  const act = useAction();
  const drop = (bead: Bead, to: Group) => {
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
          const cards = beads.filter((bead) => bead.group === group);
          if (cards.length === 0 && RARE.has(group)) return null;
          const move = dragged && moveOf(dragged.group, group);
          return (
            <section
              aria-label={t(group)}
              className={styles.column}
              data-column={group}
              data-drop={move ? (over === group ? "over" : "can") : undefined}
              key={group}
              onDragLeave={(event) => {
                // Also told when the pointer goes on to a card in it.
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
                {t(group)} <span className={styles.count}>{cards.length}</span>
              </h2>
              {move ? <p className={styles.hint}>{t(HINTS[move])}</p> : null}
              <ul className={styles.cards}>
                {cards.map((bead) => {
                  const key = keyOf(bead);
                  return (
                    <li
                      className={styles.card}
                      data-bead={bead.id}
                      data-moving={key === moving ? "" : undefined}
                      data-opened={key === opened ? "" : undefined}
                      draggable={group !== "blocked"}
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
                      <button aria-pressed={key === opened} className={styles.cardOpen} onClick={() => onOpen(bead)} type="button">
                        {bead.title}
                      </button>
                      <About bead={bead} projectName={projectNameOf(bead)} titleOf={titleOf(bead)} />
                      {bead.session !== "" && group !== "done" ? <Chat session={bead.session} /> : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
