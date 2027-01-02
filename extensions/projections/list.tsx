// The drawings to pick from, in a card and in the pane.
import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import { Waiting } from "./drawing.tsx";
import { messages } from "./messages.ts";
import { NoProgram } from "./no-program.tsx";
import type { Listed } from "./own.ts";
import styles from "./projections.module.css";
import { useNewest } from "./use-ask.ts";

type Props = {
  readonly session: SessionId;
  readonly conversation: ConversationKey;
  readonly picked: string | undefined;
  readonly onPick: (id: string) => void;
};

/** The own ones need no name when there are no others. */
function groupsOf(drawings: readonly Listed[]) {
  const ready = drawings.filter(({ problem }) => problem === undefined);
  const groups = [
    { name: "own" as const, drawings: ready.filter(({ isOwn }) => isOwn) },
    { name: "offered" as const, drawings: ready.filter(({ isOwn }) => !isOwn) },
    { name: "notReady" as const, drawings: drawings.filter(({ problem }) => problem !== undefined) },
  ].filter(({ drawings }) => drawings.length > 0);
  return groups.length === 1 && ready.length > 0 ? groups.map(({ drawings }) => ({ name: undefined, drawings })) : groups;
}

type WithDrawingsProps = Pick<Props, "session" | "conversation"> & { readonly children: (drawings: readonly Listed[]) => ReactNode };

/** `children` gets the drawings of the project. Without any, this says why. */
export function WithDrawings({ session, conversation, children }: WithDrawingsProps) {
  const { t } = useMessages(messages);
  const [tries, setTries] = useState(0);
  const { value: list, error } = useNewest(session, `${conversation} ${tries}`, (helper, ctx, old) => helper.list({ conversation, old }, ctx));
  const again = () => setTries(tries + 1);
  if (error !== undefined)
    return (
      <div className={styles.ask}>
        <ErrorLine text={error} />
        <Button hierarchy="secondary" onClick={again}>
          {t("tryAgain")}
        </Button>
      </div>
    );
  if (!list) return <Waiting>{t("loading")}</Waiting>;
  if (list.kind === "noProgram") return <NoProgram conversation={conversation} missing={list} onInstalled={again} session={session} />;
  if (list.kind === "noRepository") return <p className={styles.note}>{t("noRepository")}</p>;
  if (list.drawings.length === 0) return <p className={styles.note}>{t("none")}</p>;
  return children(list.drawings);
}

export const Drawings = ({ session, conversation, picked, onPick }: Props) => (
  <WithDrawings conversation={conversation} session={session}>
    {(drawings) => <DrawingList drawings={drawings} onPick={onPick} picked={picked} />}
  </WithDrawings>
);

type DrawingListProps = Pick<Props, "picked" | "onPick"> & { readonly drawings: readonly Listed[] };

export function DrawingList({ drawings, picked, onPick }: DrawingListProps) {
  const { t } = useMessages(messages);
  return (
    <nav aria-label={t("drawings")} className={styles.drawings}>
      {groupsOf(drawings).map(({ name, drawings }) => (
        <section key={name ?? ""}>
          {name && <h3>{t(name)}</h3>}
          <ul>
            {drawings.map(({ id, title, about, runsCode, problem }) => (
              <li key={id}>
                {problem === undefined ? (
                  <button aria-current={id === picked || undefined} data-projections-id={id} onClick={() => onPick(id)} title={about || title} type="button">
                    <span>{title}</span>
                    {runsCode ? <small>{t("runsCode")}</small> : null}
                  </button>
                ) : (
                  <div className={styles.notReady} title={problem}>
                    {title}
                    <small>{problem}</small>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}
