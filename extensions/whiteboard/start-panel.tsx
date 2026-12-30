// The sessions an agent proposes for items on the board: nothing starts until a person has read the tasks and pressed.
import { Button, TextArea } from "@earendil-works/elanor-react";
import { type Access, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { type BoardKind, TASK_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import type { Worked } from "./src/elements.ts";
import styles from "./start-panel.module.css";

export function StartPanel({
  items,
  draw,
  onDrop,
}: {
  readonly items: readonly Worked[];
  readonly draw: Access<typeof BoardKind.contract, "draw">;
  readonly onDrop: (items: readonly string[]) => void;
}) {
  const { t } = useMessages(messages);
  const start = useAction(draw);
  /** What this person made of a task, by the task as it was proposed: a new proposal shows as it is. */
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  const waiting = items.flatMap(({ id, title, task }) => {
    const key = `${id} ${task}`;
    return task ? [{ id, key, title, task: typed[key] ?? task }] : [];
  });
  if (waiting.length === 0) return null;
  const forget = () => setTyped({});
  return (
    <section className={styles.panel} aria-label={t("wantsToStart", waiting.length)} data-start-panel="">
      <h2 className={styles.title}>{t("wantsToStart", waiting.length)}</h2>
      <p className={styles.hint}>{t("startsAsYou")}</p>
      <div className={styles.tasks}>
        {waiting.map(({ id, key, title, task }, at) => (
          <details key={id} open={at === 0}>
            <summary>{title || t("untitled")}</summary>
            <TextArea
              aria-label={t("taskFor", title || t("untitled"))}
              disabled={start.pending}
              maxLength={TASK_MAX}
              onValueChange={(next: string) => setTyped((now) => ({ ...now, [key]: next }))}
              rows={4}
              value={task}
            />
          </details>
        ))}
      </div>
      <ErrorLine text={start.error} />
      <div className={styles.actions}>
        <Button
          hierarchy="tertiary"
          disabled={start.pending}
          onClick={() => {
            onDrop(waiting.map(({ id }) => id));
            forget();
          }}
        >
          {t("notNow")}
        </Button>
        <Button
          disabled={waiting.some(({ task }) => task.trim() === "")}
          pending={start.pending}
          onClick={async () => {
            const done = await start.run((ctx) => draw.start({ items: waiting.map(({ id, task }) => ({ id, task })) }, ctx));
            if (done.kind === "done") forget();
          }}
        >
          {t("start", waiting.length)}
        </Button>
      </div>
    </section>
  );
}
