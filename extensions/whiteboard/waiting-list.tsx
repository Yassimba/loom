// Who on this board waits for you, the longest first: a button in the corner, there only while someone does.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Popover, useLinks, useMessages, usePopup, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useAsking } from "./asking.ts";
import { messages } from "./messages.ts";
import { colorOf, type Owners } from "./owners.tsx";
import { initials, WORDS } from "./sessions-layer.tsx";
import type { Worked } from "./src/elements.ts";
import styles from "./waiting-list.module.css";

const FIRST = { "needs-you": 0, failed: 1, "new-answer": 2 } as const;

export function WaitingList({ items, owners }: { readonly items: readonly Worked[]; readonly owners: Owners }) {
  const { t } = useMessages(messages);
  const popup = usePopup();
  const links = useLinks();
  const asking = useAsking();
  const here = [...new Set(items.flatMap(({ sessions }) => sessions))];
  const waiting = here
    .flatMap((session) => {
      const one = asking.get(session);
      return one ? [{ session: session as WorkspaceId, ...one }] : [];
    })
    .sort((a, b) => FIRST[a.why] - FIRST[b.why] || a.since - b.since);
  const names = useTargetNames({ workspaces: waiting.map(({ session }) => session) }).workspaces;
  if (waiting.length === 0) return null;
  /** The items it is on, but for one that is called as it is. */
  const on = (session: string, name: string) =>
    items
      .filter(({ sessions, title }) => title !== "" && title !== name && sessions.includes(session))
      .map(({ title }) => title)
      .join(", ");
  return (
    <Popover.Root popup={popup}>
      <Popover.Trigger
        render={
          <button type="button" className={styles.opener} data-why={waiting[0]!.why}>
            <span className={styles.dot} aria-hidden="true" />
            {t("waiting", waiting.length)}
          </button>
        }
      />
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={6}>
          <Popover.Popup aria-label={t("waiting", waiting.length)} className={styles.popup} data-waiting-list="">
            {waiting.map(({ session, why, since }) => {
              const name = names.get(session)?.name || t("kind");
              return (
                <button
                  key={session}
                  type="button"
                  className={styles.row}
                  data-why={why}
                  onClick={() => {
                    popup.onOpenChange(false);
                    links.open({ kind: "workspace", workspace: session });
                  }}
                >
                  <span className={styles.face} style={colorOf(owners.get(session))} aria-hidden="true">
                    {initials(name)}
                  </span>
                  <span className={styles.about}>
                    <span className={styles.name}>{name}</span>
                    {on(session, name) && <span className={styles.place}>{on(session, name)}</span>}
                  </span>
                  <span className={styles.why}>
                    {t(WORDS[why])}
                    <TimeAgo at={since} className={styles.since} />
                  </span>
                </button>
              );
            })}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
