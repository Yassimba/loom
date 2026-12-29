import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, ButtonLink, IconButton, Message, Modal } from "@earendil-works/elanor-react";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { CloseIcon, ErrorLine, OpenInNewIcon, plugin, type RouteShape, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CommandScopeProvider, type ModalRouteProps, openModalRoute, useModalRouteHref, useOverlayCommandScope } from "@earendil-works/pi-roam/v1/web/kit";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Id, type ReadAnswer, type SharedSession } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./peek.module.css";
import { sharedPis as shared } from "./plugin.ts";
import { linkTo, withNewest, withOlder } from "./shared-session.ts";
import { useInMacApp, useReader, useSharedPis } from "./use-shared.ts";

/** A shared session, read here: their whole Pi takes seconds to load over the relay, its messages a moment. */
export const Peek = plugin(shared.name).modalRoute("session");

type At = Pick<SharedSession, "pi" | "session">;
export const peekRoute: RouteShape<At | undefined> = {
  parse: ([pi, session, ...inner]) =>
    checkValue(Id, pi) === undefined && checkValue(Id, session) === undefined ? { value: { pi, session } as At, inner } : undefined,
  format: (at) => (at ? [at.pi, at.session] : []),
};
export const openPeek = (at: At) => openModalRoute(Peek, peekRoute.format(at));
export function usePeekHref() {
  const href = useModalRouteHref();
  return (at: At) => href(Peek, peekRoute.format(at));
}

const NEWEST = 60;
const KEPT = 20;
/** The sessions read last, on this page: one opened again shows at once, then what is new. */
const kept = new Map<string, ReadAnswer>();
const reading = new Map<string, Promise<ReadAnswer | undefined>>();
const keyOf = ({ pi, session }: At) => `${pi}:${session}`;

function keep(key: string, answer: ReadAnswer) {
  kept.delete(key);
  kept.set(key, answer);
  for (const old of kept.keys()) if (kept.size > KEPT) kept.delete(old);
}

/** Reads a session's newest messages: the press on its row starts it, before the click opens it. */
export function useRead() {
  const { read, action } = useReader();
  const { overlap } = action;
  const newest = useCallback(
    (at: At) => {
      const key = keyOf(at);
      const running = reading.get(key);
      if (running || !read) return running;
      const run = overlap((ctx) => read({ ...at, limit: NEWEST } as Parameters<typeof read>[0], ctx)).then((result) => {
        reading.delete(key);
        if (result.kind !== "done") return undefined;
        const answer = withNewest(kept.get(key), result.value);
        keep(key, answer);
        return answer;
      });
      reading.set(key, run);
      return run;
    },
    [read, overlap],
  );
  return { newest, read, action };
}

export function PeekPart({ route, close }: ModalRouteProps<At | undefined>) {
  const scope = useOverlayCommandScope();
  const list = useRef<HTMLDivElement>(null);
  return (
    <Modal.Root open onOpenChange={(open) => open || close()}>
      <Modal.Portal>
        <Modal.Backdrop variant="blur" />
        <Modal.Viewport>
          <Modal.Popup className={styles.popup} initialFocus={list} ref={scope.ref}>
            <CommandScopeProvider scope={scope}>{route.value && <Session key={keyOf(route.value)} at={route.value} list={list} />}</CommandScopeProvider>
          </Modal.Popup>
        </Modal.Viewport>
      </Modal.Portal>
    </Modal.Root>
  );
}

function Session({ at, list }: { at: At; list: React.RefObject<HTMLDivElement | null> }) {
  const { t } = useMessages(messages);
  const app = useInMacApp();
  const pi = useSharedPis()?.find((row) => row.pi === at.pi);
  const session = pi?.sessions.find((row) => row.session === at.session);
  const { newest, read, action } = useRead();
  const [shown, setShown] = useState(() => kept.get(keyOf(at)));
  const touchedAt = session?.touchedAt;
  // `touchedAt`: a session that moved on is read again.
  useEffect(() => {
    let current = true;
    void newest(at)?.then((answer) => current && answer && setShown(answer));
    return () => {
      current = false;
    };
  }, [at, newest, touchedAt]);
  const older = () =>
    action.run(async (ctx) => {
      if (!read || !shown?.before) return;
      const answer = withOlder(shown, await read({ ...at, before: shown.before, limit: NEWEST } as Parameters<typeof read>[0], ctx));
      keep(keyOf(at), answer);
      setShown(answer);
    });
  return (
    <>
      <header className={styles.head}>
        <div className={styles.title}>
          <Modal.Title className={styles.name}>{session?.name || t("unnamed")}</Modal.Title>
          {pi && <p className={styles.place}>{session?.project ? `${pi.owner} › ${session.project.name}` : pi.owner}</p>}
        </div>
        {pi && (
          <ButtonLink
            hierarchy="secondary"
            href={linkTo({ ...at, organization: pi.organization }, app)}
            iconEnd={<OpenInNewIcon />}
            target={app ? undefined : "_blank"}
            rel="noopener noreferrer"
          >
            {t("openIn", pi.owner)}
          </ButtonLink>
        )}
        <Modal.Close render={<IconButton aria-label={t("close")} />}>
          <CloseIcon />
        </Modal.Close>
      </header>
      {/* Laid out from its end, so it opens at the newest message and stays there. */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard scrolls it. */}
      <div className={styles.list} ref={list} tabIndex={0}>
        <div>
          <ErrorLine text={action.error} />
          {!shown && !action.error && <Loading />}
          {shown?.before !== undefined && (
            <Button className={styles.older} hierarchy="tertiary" disabled={action.pending} onClick={() => void older()}>
              {t("older")}
            </Button>
          )}
          {shown && <Entries entries={shown.entries} />}
        </div>
      </div>
    </>
  );
}

function Loading() {
  return (
    <div className={styles.entries} aria-hidden>
      <Message.Skeleton align="end" />
      <Message.Skeleton lines={4} />
      <Message.Skeleton align="end" />
      <Message.Skeleton lines={3} />
    </div>
  );
}

type Entry = ReadAnswer["entries"][number];
const Entries = memo(function Entries({ entries }: { entries: readonly Entry[] }) {
  const { t } = useMessages(messages);
  return (
    <div className={styles.entries}>
      {entries.map((entry, i) => {
        // The tools of answers without words count with the words before them.
        if (!entry.text && entries[i - 1]?.tools) return null;
        let steps = entry.tools?.length ?? 0;
        for (let next = i + 1; entry.tools && !entries[next]?.text && entries[next]?.tools; next++) steps += entries[next]?.tools?.length ?? 0;
        return (
          <div key={entry.entry} className={styles.entry}>
            {entry.text && <Said entry={entry} />}
            {steps > 0 && <p className={styles.steps}>{t("steps", steps)}</p>}
          </div>
        );
      })}
    </div>
  );
});

/** Drawn once: only new messages cost anything when a session moves on. */
const Said = memo(
  function Said({ entry: { role, author, text } }: { entry: Entry }) {
    if (role === "assistant") return <Markdown breaks components={imageLinks} text={text} />;
    return (
      <Message.Root align="end">
        <Message.Bubble>
          {author && <Message.Sender>{author}</Message.Sender>}
          <Message.Text>{text}</Message.Text>
        </Message.Bubble>
      </Message.Root>
    );
  },
  (before, after) => before.entry.entry === after.entry.entry && before.entry.text === after.entry.text,
);
