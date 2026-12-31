import { BACKGROUND_CONTEXT, map, type Schema, unknown } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, plugin, useHeld, useMessages, usePageSlot, useRegistry } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDark } from "../whiteboard/use-dark.ts";
import { answerText, type CardState } from "./answer.ts";
import styles from "./card.module.css";
import { Renderers } from "./contract.web.ts";
import { CardPlace, Guarded, libraryWith } from "./extended.tsx";
import { useOpenUi } from "./load.ts";
import { messages } from "./messages.ts";
import type { OpenUi } from "./openui.d.ts";
import type { CardData } from "./own.ts";
import { genui } from "./plugin.ts";
import { CardPictures } from "./screenshot-view.tsx";
import { theme } from "./theme.ts";
import { TooOld } from "./too-old.tsx";

const NO_FIELDS = [] as const;
const Kept = plugin(genui.name).pageSlot<CardState>("filled-in", { initial: {}, stored: { version: 1, schema: map(unknown()) as Schema<CardState> } });

export function CardEntry({ committed, conversation, entry, session }: EntryRendererProps<CardData>) {
  const { t } = useMessages(messages);
  const place = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [error, setError] = useState<string>();
  const openui = useOpenUi(seen);
  const inChat = useMemo(() => ({ session, conversation }), [session, conversation]);
  const talk = useHeld(AgentConversation, { session, conversation }, NO_FIELDS);
  const send = talk.kind === "ready" ? talk.held.can.send : undefined;

  useEffect(() => {
    const element = place.current;
    if (!element || seen) return;
    const observer = new IntersectionObserver(([place]) => place?.isIntersecting && setSeen(true), { rootMargin: "50%" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);

  const say = (text: string) => {
    if (!send) return setError(t("cantWrite"));
    setError(undefined);
    send
      .submit({ parts: [text], whenBusy: "followUp", requestId: `card:${crypto.randomUUID()}` }, BACKGROUND_CONTEXT)
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)));
  };
  return (
    <div className={styles.place} data-genui-card ref={place}>
      {openui && openui !== "failed" && committed && (
        <CardPlace.Provider value={inChat}>
          <Guarded broken={t("failed")}>
            <CardPictures.Provider value={entry.data.pictures}>
              <Drawn data={entry.data} id={`${session}:${committed.id}`} openui={openui} say={say} />
            </CardPictures.Provider>
          </Guarded>
        </CardPlace.Provider>
      )}
      {openui === "failed" && <TooOld />}
      {error !== undefined && <ErrorLine text={error} />}
    </div>
  );
}

type DrawnProps = { readonly openui: OpenUi; readonly data: CardData; readonly id: string; readonly say: (text: string) => void };

function Drawn({ openui, data: { card, from }, id, say }: DrawnProps) {
  const { t } = useMessages(messages);
  const isDark = useDark();
  const renderers = useRegistry(Renderers);
  const library = useMemo(() => libraryWith(openui, renderers ?? new Map(), from), [openui, renderers, from]);
  const [kept, keep] = usePageSlot(Kept, id);
  const [firstState] = useState(kept);
  const declared = useRef<CardState>({});
  const [isBroken, setBroken] = useState(false);
  const { Renderer, ThemeProvider } = openui;
  return (
    <ThemeProvider darkTheme={theme} lightTheme={theme} mode={isDark ? "dark" : "light"}>
      <Renderer
        initialState={firstState}
        library={library}
        onAction={({ type, params, humanFriendlyMessage }) => {
          if (!navigator.userActivation.isActive) return;
          const url = String(params.url);
          if (type === "open_url" && /^https?:\/\//i.test(url)) window.open(url, "_blank", "noopener,noreferrer");
          else if (type === "continue_conversation") say(answerText(humanFriendlyMessage, card, kept, declared.current));
        }}
        onError={(errors) => setBroken(errors.some(({ code, severity }) => severity !== "warning" && code !== "excess-args" && code !== "type-mismatch"))}
        onParseResult={(result) => {
          declared.current = result?.stateDeclarations ?? {};
        }}
        onStateUpdate={(next) => keep(next)}
        response={card}
      />
      {isBroken && <ErrorLine text={t("partFailed")} />}
    </ThemeProvider>
  );
}
