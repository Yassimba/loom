import { IconButton } from "@earendil-works/elanor-react";
import type { MessagesOf, Translator } from "@earendil-works/pi-roam/v1";
import { OpenInFullIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { genuiExtension } from "../genui/contract.web.ts";
import { Projection, ProjectionList, ProjectionTabs } from "./card-parts.ts";
import { type Look, PaneToken } from "./contract.web.ts";
import { Drawing } from "./drawing.tsx";
import { Drawings, WithDrawings } from "./list.tsx";
import { messages } from "./messages.ts";
import styles from "./projections.module.css";
import { DrawingTabs } from "./tabs.tsx";

export const cardParts = genuiExtension((genui) => {
  genui.registerRenderer(Projection, ({ parameters: { id, before, after }, session, conversation, set }) => {
    const { t } = useMessages(messages);
    const side = useSessionSide();
    const [isOpen, setOpen] = useState(false);
    const look: Look = before || after ? { before, after } : "now";
    return (
      <section aria-label={id} className={styles.card} data-open={isOpen || undefined} data-projections-card={id}>
        <Drawing
          after={after}
          before={before}
          conversation={conversation}
          head={(title) =>
            title && (
              <>
                <button
                  aria-label={t("open", title)}
                  className={styles.title}
                  disabled={!side}
                  onClick={() => side?.open(PaneToken, { look, id })}
                  title={t("openPane")}
                  type="button"
                >
                  {title}
                </button>
                {look === "now" ? null : <small>{aboutLook(look, t)}</small>}
              </>
            )
          }
          id={id}
          key={JSON.stringify([id, before, after])}
          onDetails={setOpen}
          onPick={(label) => set("picked", label)}
          session={session}
        />
      </section>
    );
  });
  genui.registerRenderer(ProjectionTabs, ({ parameters: { before, after, ids, picked }, session, conversation, set }) => {
    const { t } = useMessages(messages);
    const side = useSessionSide();
    const [open, setOpen] = useState(picked);
    const look: Look = before || after ? { before, after } : "now";
    return (
      <section aria-label={t("drawings")} className={styles.card} data-projections-card="">
        <WithDrawings conversation={conversation} session={session}>
          {(all) => (
            <DrawingTabs
              after={after}
              before={before}
              conversation={conversation}
              drawings={
                ids?.length ? ids.map((id) => all.find((each) => each.id === id) ?? { id, title: id }) : all.filter(({ problem }) => problem === undefined)
              }
              head={(id) => (
                <>
                  <small>{aboutLook(look, t)}</small>
                  {side && (
                    <IconButton
                      aria-label={t("openPane")}
                      density="compact"
                      hierarchy="tertiary"
                      onClick={() => side.open(PaneToken, { look, id })}
                      title={t("openPane")}
                    >
                      <OpenInFullIcon />
                    </IconButton>
                  )}
                </>
              )}
              key={JSON.stringify([before, after])}
              onPick={(id) => {
                setOpen(id);
                set("picked", id);
              }}
              picked={open}
              session={session}
            />
          )}
        </WithDrawings>
      </section>
    );
  });
  genui.registerRenderer(ProjectionList, ({ parameters: { picked }, set, ...place }) => (
    <Drawings {...place} onPick={(id) => set("picked", id)} picked={picked} />
  ));
});

type Say = Translator<typeof messages.namespace, MessagesOf<typeof messages>>;

export function aboutLook(look: Look, t: Say): string {
  if (typeof look === "string") return t(look);
  const [before, after] = [look.before, look.after].map((name) => (name && /^[0-9a-f]{40}$/.test(name) ? name.slice(0, 7) : name));
  if (before && after) return t("between", before, after);
  if (before) return t("since", before);
  return after ? t("at", after) : t("now");
}
