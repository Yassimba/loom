// One drawing, in a frame that is sealed off from Pi.
import { Button, IconButton } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, RefreshIcon, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { useDark } from "../whiteboard/use-dark.ts";
import { FRAME_PATH } from "./frame-path.ts";
import { messages } from "./messages.ts";
import { NoProgram } from "./no-program.tsx";
import type { Changes } from "./own.ts";
import styles from "./projections.module.css";
import { type Colors, heard, hello, theme } from "./src/bridge.ts";
import { useNewest } from "./use-ask.ts";

const NO_FIELDS = [] as const;
const HELLO_MS = 250;
/** Far longer than a drawing takes to start, also on a phone. */
const START_MS = 30_000;

export type DrawingProps = {
  readonly session: SessionId;
  readonly conversation: ConversationKey;
  readonly id: string;
  readonly before?: string | undefined;
  readonly after?: string | undefined;
  readonly onPick?: ((label: string) => void) | undefined;
  readonly onDetails?: ((isOpen: boolean) => void) | undefined;
  readonly onDrawn?: ((changes: Changes | null) => void) | undefined;
  /** It is on the screen, not only made. */
  readonly onReady?: (() => void) | undefined;
  /** What stands above it. The title is only known once it is drawn. */
  readonly head: (title: string | undefined) => ReactNode;
};

type Shown = { readonly machine: MachineId; readonly path: string; readonly same: string };

/** Give it another `key` for another drawing, so that a Run never counts for the next one. */
export function Drawing({ session, conversation, id, before, after, onPick, onDetails, onDrawn, onReady, head }: DrawingProps) {
  const { t } = useMessages(messages);
  const [order, setOrder] = useState({ run: false, again: 0 });
  const [title, setTitle] = useState<string>();
  const [shown, setShown] = useState<Shown>();
  const {
    value: drawn,
    error,
    isUpdating,
  } = useNewest(session, JSON.stringify([id, before, after, order]), (helper, ctx, old) =>
    helper.draw({ conversation, id, ...(before && { before }), ...(after && { after }), run: order.run, again: order.again > 0, old }, ctx),
  );
  const tellDrawn = useEffectEvent(() => drawn?.kind === "drawn" && onDrawn?.(drawn.changes ?? null));
  useEffect(() => void tellDrawn(), [drawn]);
  const drawAgain = () => {
    setShown(undefined);
    setOrder({ ...order, again: order.again + 1 });
  };
  const body = () => {
    if (error !== undefined)
      return (
        <div className={styles.ask}>
          <ErrorLine text={error} />
          <Button hierarchy="secondary" onClick={drawAgain}>
            {t("tryAgain")}
          </Button>
        </div>
      );
    if (!drawn) return <Waiting>{t("drawing")}</Waiting>;
    if (drawn.kind === "noProgram") return <NoProgram conversation={conversation} missing={drawn} onInstalled={drawAgain} session={session} />;
    if (drawn.kind === "runsCode")
      return (
        <div className={styles.ask}>
          <p>{t("mustRun")}</p>
          <Button data-projections-run="" hierarchy="secondary" onClick={() => setOrder({ ...order, run: true })}>
            {t("run")}
          </Button>
        </div>
      );
    const newest: Shown = { machine: drawn.machine as MachineId, path: drawn.path, same: drawn.same };
    // The old page stays until the new one can take its place, and for good when that shows the same.
    const pages = shown && shown.same !== newest.same ? [shown, newest] : [newest];
    return pages.map((page) => {
      const isFront = page === pages[0];
      return (
        <div className={isFront ? styles.page : styles.coming} key={page.same}>
          <Page
            machine={page.machine}
            onDetails={isFront ? onDetails : undefined}
            onPick={isFront ? onPick : undefined}
            onReady={() => {
              if (!isFront) onDetails?.(false);
              setShown(page);
              onReady?.();
            }}
            onTitle={setTitle}
            path={page.path}
            session={session}
            title={title ?? id}
          />
        </div>
      );
    });
  };
  const isComing = error === undefined && (!drawn || drawn.kind === "drawn");
  return (
    <div className={styles.stage} data-comparing={before ? "" : undefined}>
      <header className={styles.head}>
        {head(title ?? (isComing ? undefined : id))}
        {isUpdating && <small className={styles.updating}>{t("updating")}</small>}
        {drawn?.kind === "drawn" && (
          <IconButton aria-label={t("again")} density="compact" hierarchy="tertiary" onClick={drawAgain} title={t("again")}>
            <RefreshIcon />
          </IconButton>
        )}
      </header>
      <div className={styles.body}>{body()}</div>
    </div>
  );
}

export const Waiting = ({ children }: { readonly children: ReactNode }) => (
  <p aria-busy="true" className={styles.note}>
    {children}
  </p>
);

type PageProps = {
  readonly session: SessionId;
  readonly machine: MachineId;
  readonly path: string;
  readonly title: string;
  readonly onTitle: (title: string) => void;
  readonly onPick: ((label: string) => void) | undefined;
  readonly onDetails: ((isOpen: boolean) => void) | undefined;
  readonly onReady: (() => void) | undefined;
};

/** Read with the rights of the person who looks. */
function Page({ session, machine, path: given, ...rest }: PageProps) {
  // A later page with the same drawing changes nothing here.
  const [path] = useState(given);
  const { t } = useMessages(messages);
  const held = useHeld(Files, { workspace: session, machine }, NO_FIELDS);
  const [read, setRead] = useState<{ readonly html: string } | { readonly error: string }>();
  const files = held.kind === "ready" ? held.held.plain : undefined;
  const isReady = files !== undefined;
  useEffect(() => {
    if (!files) return;
    let gone = false;
    const load = async () => {
      const { url } = await files.download({ path, lasts: "once" }, BACKGROUND_CONTEXT);
      const response = await fetch(url);
      if (!response.ok) throw new Error(t("broken"));
      const html = await response.text();
      if (!gone) setRead({ html });
    };
    load().catch((error: unknown) => gone || setRead({ error: error instanceof Error ? error.message : String(error) }));
    return () => {
      gone = true;
    };
  }, [isReady, path]);
  if (held.kind === "failed") return <ErrorLine text={held.error} />;
  if (held.kind === "unavailable") return <ErrorLine text={held.why ?? t("unavailable")} />;
  if (!read) return <Waiting>{t("drawing")}</Waiting>;
  if ("error" in read) return <ErrorLine text={read.error} />;
  return <Frame html={read.html} {...rest} />;
}

type FrameProps = Pick<PageProps, "title" | "onTitle" | "onPick" | "onDetails" | "onReady"> & { readonly html: string };

function Frame({ html, title, onTitle, onPick, onDetails, onReady }: FrameProps) {
  const { t } = useMessages(messages);
  const frame = useRef<HTMLIFrameElement>(null);
  const isDark = useDark();
  const [state, setState] = useState<"starting" | "ready" | "broken">("starting");
  const hasPicked = useRef(false);
  const say = (message: unknown) => frame.current?.contentWindow?.postMessage(message, "*");
  const hear = useEffectEvent(({ source, data }: MessageEvent) => {
    if (!source || source !== frame.current?.contentWindow) return;
    const message = heard(data);
    // Also when the browser loads the frame anew, because Pi moved it.
    if (message?.kind === "empty") {
      setState("starting");
      onDetails?.(false);
      say({ projectionsPage: html });
    }
    if (message?.kind === "details") onDetails?.(message.isOpen);
    if (message?.kind === "ready") {
      if (message.title) onTitle(message.title);
      setState("ready");
      onReady?.();
    }
    if (message?.kind === "selection" && (message.label !== undefined || hasPicked.current)) {
      hasPicked.current = true;
      onPick?.(message.label ?? "");
    }
  });
  // Before the frame can say that it is there.
  useEffect(() => {
    addEventListener("message", hear);
    return () => removeEventListener("message", hear);
  }, []);
  useEffect(() => {
    if (state !== "starting") return;
    const greet = setInterval(() => say(hello), HELLO_MS);
    const late = setTimeout(() => setState("broken"), START_MS);
    return () => {
      clearInterval(greet);
      clearTimeout(late);
    };
  }, [state]);
  useEffect(() => {
    if (state === "ready" && frame.current) say(theme(isDark, colorsAt(frame.current)));
  }, [state, isDark]);
  return (
    <>
      {state === "starting" && <Waiting>{t("drawing")}</Waiting>}
      {state === "broken" && <ErrorLine text={t("broken")} />}
      <iframe
        className={styles.frame}
        data-projections-frame={state}
        ref={frame}
        referrerPolicy="no-referrer"
        // The page's own rules seal it too. This stays if a proxy drops them.
        sandbox="allow-scripts"
        src={FRAME_PATH}
        title={t("frame", title)}
      />
    </>
  );
}

const TOKENS: Colors = {
  background: "background-canvas",
  text: "text-primary",
  muted: "text-secondary",
  border: "border-secondary",
  accent: "text-link",
  focus: "focus-ring",
};

/** Pi's colors as the browser has worked them out, because the drawing can't read Pi's names for them. */
function colorsAt(place: HTMLElement): Colors {
  const probe = (place.parentElement ?? document.body).appendChild(document.createElement("i"));
  const read = (token: string) => {
    probe.style.color = `var(--semantic-color-${token})`;
    return getComputedStyle(probe).color;
  };
  const colors = Object.fromEntries(Object.entries(TOKENS).map(([name, token]) => [name, read(token)])) as Colors;
  probe.remove();
  return colors;
}
