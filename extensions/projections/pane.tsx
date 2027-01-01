// Every drawing of the project beside the chat, as the code is now or as a change reshapes it.
import { Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { CheckIcon, ExpandMoreIcon, Menu, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { aboutLook } from "./cards.tsx";
import type { Look, Shown } from "./contract.web.ts";
import { Waiting } from "./drawing.tsx";
import { DrawingList, WithDrawings } from "./list.tsx";
import { messages } from "./messages.ts";
import styles from "./projections.module.css";
import { DrawingTabs } from "./tabs.tsx";

const NO_FIELDS = [] as const;
type PaneProps = SidePartProps<Shown | undefined>;

/** The tab that says why some can't be drawn. No drawing has this id. */
const NOT_READY = "?";

export function Pane({ session, conversation, route }: PaneProps) {
  const { t } = useMessages(messages);
  const { look: asked, id } = route.value ?? {};
  const sides = useSides({ session, conversation });
  const usual = sides.branch ? "branch" : sides.uncommitted ? "uncommitted" : "now";
  // The branch or the changes may be gone since someone chose them.
  const isGone = typeof asked === "string" && asked !== "now" && !sides[asked];
  const look = asked === undefined || isGone ? usual : asked;
  const range = typeof look === "object" ? look : look === "now" ? {} : sides[look];
  const looks: Look[] = ["now", ...(["uncommitted", "branch"] as const).filter((each) => sides[each]), ...(typeof look === "object" ? [look] : [])];
  return (
    <div className={styles.pane} data-projections-pane="">
      {range && (sides.isRead || typeof look === "object") ? (
        <WithDrawings conversation={conversation} session={session}>
          {(all) => {
            const notReady = all.filter(({ problem }) => problem !== undefined);
            return (
              <DrawingTabs
                after={range.after}
                before={range.before}
                conversation={conversation}
                drawings={all.filter(({ problem }) => problem === undefined)}
                head={(id) =>
                  looks.length > 1 ? (
                    <Choice label={t("whatToShow")} name={aboutLook(look, t)}>
                      {looks.map((each) => (
                        <Chosen isChosen={each === look} key={JSON.stringify(each)} onChoose={() => route.go({ look: each, id })}>
                          {aboutLook(each, t)}
                        </Chosen>
                      ))}
                    </Choice>
                  ) : (
                    <small>{aboutLook(look, t)}</small>
                  )
                }
                key={JSON.stringify(range)}
                last={
                  notReady.length > 0
                    ? { id: NOT_READY, label: t("notReady"), content: <DrawingList drawings={notReady} onPick={() => {}} picked={undefined} /> }
                    : undefined
                }
                onPick={(next) => route.go({ look, id: next })}
                picked={id}
                session={session}
              />
            );
          }}
        </WithDrawings>
      ) : (
        <Waiting>{t("loading")}</Waiting>
      )}
    </div>
  );
}

type ChoiceProps = { readonly label: string; readonly name: string; readonly children: ReactNode };

/** What is chosen now, which opens the other choices. */
const Choice = ({ label, name, children }: ChoiceProps) => (
  <Menu.Root>
    <Menu.Trigger render={<button aria-label={`${label}: ${name}`} className={styles.choice} title={label} type="button" />}>
      <span>{name}</span>
      <ExpandMoreIcon />
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner align="start" sideOffset={4}>
        <Menu.Popup>{children}</Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>
);

type ChosenProps = { readonly isChosen: boolean; readonly onChoose: () => void; readonly children: ReactNode };

const Chosen = ({ isChosen, onChoose, children }: ChosenProps) => (
  <Menu.Item aria-current={isChosen || undefined} closeOnClick icon={isChosen ? <CheckIcon /> : <span />} onClick={onChoose}>
    {children}
  </Menu.Item>
);

type Side = { readonly before: string; readonly after?: undefined };
type Sides = { readonly isRead: boolean; readonly uncommitted?: Side; readonly branch?: Side };

/** What the project can be compared with, from Pi's own version control. */
function useSides({ session, conversation }: Pick<PaneProps, "session" | "conversation">): Sides {
  const where = useConversationLocation(session, conversation);
  const at = where.kind === "ready" ? where.chosen : undefined;
  const vcs = useHeld(Vcs, { session }, NO_FIELDS);
  const review = vcs.kind === "ready" ? vcs.held.plain : undefined;
  // The drawings themselves then say what is wrong.
  const isMissing = vcs.kind === "failed" || vcs.kind === "unavailable" || (where.kind === "ready" && !at);
  const action = useAction();
  const [sides, setSides] = useState<Sides>({ isRead: false });
  const read = useEffectEvent(async () => {
    if (isMissing) return setSides({ isRead: true });
    if (!review || !at) return;
    const result = await action.overlap((ctx) => review.stack({ at }, ctx));
    if (result.kind !== "done" || result.value.kind !== "repository") return setSides({ isRead: true });
    const { revisions, base } = result.value.stack;
    setSides({
      isRead: true,
      ...(revisions[0]?.kind === "working" && { uncommitted: { before: "HEAD" } }),
      ...(base && revisions.some(({ kind }) => kind === "commit") && { branch: { before: base.revision } }),
    });
  });
  const isReady = review !== undefined;
  const folder = at && `${at.machine} ${at.folder}`;
  useEffect(() => void read(), [isReady, isMissing, folder]);
  return sides;
}
