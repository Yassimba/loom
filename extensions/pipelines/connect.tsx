// Connects GitLab or GitHub, one question at a time: which site, then make a token, then paste it.
import { Button, ButtonLink, EmptyState, Field, Input } from "@earendil-works/elanor-react";
import { ArrowBackIcon, ChevronRightIcon, OpenInNewIcon, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Problem } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./pipelines.module.css";
import type { Doing } from "./rows.tsx";
import { siteOf } from "./words.ts";

/** The site fills in its form from this. The permissions are what merging and rerunning need; without `workflow`, GitHub
 * can refuse to merge what changes a workflow, as updates of actions do. */
const tokenPage = (host: string) =>
  siteOf(host) === "GitHub"
    ? `https://${host}/settings/tokens/new?description=Pipelines+in+Pi&scopes=repo,workflow`
    : `https://${host}/-/user_settings/personal_access_tokens?name=Pi&description=Pipelines+in+Pi&scopes=api`;

/** With pipelines to show, one line above them. */
export function ConnectLine({ sites, onOpen }: { readonly sites: readonly Problem[]; readonly onOpen: () => void }) {
  const { t } = useMessages(messages);
  const [first] = sites;
  if (!first) return null;
  // Of this one the page still shows what it had.
  const old = sites.find(({ known }) => known);
  return (
    <div className={styles.connectLine}>
      <span>{old ? t("oldNotConnected", old.host) : sites.length === 1 ? t("notConnected", first.host) : t("sitesNotConnected", sites.length)}</span>
      <Button density="compact" hierarchy="tertiary" onClick={onOpen}>
        {t("connect")}
      </Button>
    </div>
  );
}

type ConnectProps = {
  readonly sites: readonly Problem[];
  readonly plain: Doing;
  readonly onConnected: () => void;
  /** Back to the pipelines; without it there are none yet. */
  readonly onClose?: (() => void) | undefined;
};

/** In place of the page. */
export function Connect({ sites, plain, onConnected, onClose }: ConnectProps) {
  const { t } = useMessages(messages);
  const [picked, setPicked] = useState<string>();
  const [pasting, setPasting] = useState(false);
  // The first step may come by itself: only a step somebody takes moves the focus.
  const [moved, setMoved] = useState(onClose !== undefined);
  const go = (host: string | undefined, paste = false) => {
    setPicked(host);
    setPasting(paste);
    setMoved(true);
  };
  const host = picked ?? (sites.length === 1 ? sites[0]?.host : undefined);
  if (host === undefined)
    return (
      <Step focused={moved} key="which" onBack={onClose} title={t("connectTitle")}>
        <ul className={styles.sites}>
          {[...sites]
            .sort((a, b) => b.repos - a.repos)
            .map((site) => (
              <li key={site.host}>
                <button className={styles.site} onClick={() => go(site.host)} type="button">
                  <span>{site.host}</span>
                  <ChevronRightIcon />
                </button>
              </li>
            ))}
        </ul>
      </Step>
    );
  if (pasting) return <Paste host={host} onBack={() => go(host)} onConnected={onConnected} plain={plain} />;
  return (
    <Step about={t("makeToken")} focused={moved} key="make" onBack={sites.length > 1 ? () => go(undefined) : onClose} title={t("connectTo", host)}>
      <EmptyState.Actions>
        <ButtonLink href={tokenPage(host)} iconEnd={<OpenInNewIcon />} onClick={() => go(host, true)} rel="noreferrer" target="_blank">
          {t("createToken")}
        </ButtonLink>
        <Button hierarchy="tertiary" onClick={() => go(host, true)}>
          {t("haveToken")}
        </Button>
      </EmptyState.Actions>
    </Step>
  );
}

type PasteProps = { readonly host: string; readonly plain: Doing; readonly onConnected: () => void; readonly onBack: () => void };

function Paste({ host, plain, onConnected, onBack }: PasteProps) {
  const { t } = useMessages(messages);
  const [typed, setTyped] = useState("");
  const [sent, setSent] = useState("");
  const connecting = useAction();
  const token = typed.trim();
  // It is about the token that was sent, not about the one being typed now.
  const error = token === sent ? connecting.error : undefined;
  return (
    <Step onBack={onBack} title={t("connectTo", host)}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (token === "" || connecting.pending) return;
          setSent(token);
          void connecting.run(async (ctx) => {
            await plain.connect({ host, token }, ctx);
            onConnected();
          });
        }}
      >
        <Field.Root invalid={error !== undefined}>
          <Field.Label>{t("token")}</Field.Label>
          <div className={styles.tokenField}>
            <Input autoComplete="off" autoFocus onValueChange={setTyped} type="password" value={typed} />
            <Button disabled={token === ""} pending={connecting.pending} type="submit">
              {t("connect")}
            </Button>
          </div>
          {error === undefined ? (
            <Field.Description>{t("tokenKept")}</Field.Description>
          ) : (
            <Field.Error match role="alert">
              {error}
            </Field.Error>
          )}
        </Field.Root>
      </form>
    </Step>
  );
}

type StepProps = {
  readonly title: string;
  readonly about?: string;
  /** Whether its title takes the focus, as what was pressed is gone. */
  readonly focused?: boolean;
  readonly onBack: (() => void) | undefined;
  readonly children: ReactNode;
};

function Step({ title, about, focused = false, onBack, children }: StepProps) {
  const { t } = useMessages(messages);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focused) heading.current?.focus();
  }, [focused]);
  return (
    <EmptyState.Root className={styles.connect}>
      <EmptyState.Body className={styles.connectBody}>
        <EmptyState.Copy>
          <EmptyState.Title className={styles.connectTitle} level={2} ref={heading} tabIndex={-1}>
            {title}
          </EmptyState.Title>
          {about === undefined ? null : <EmptyState.Description className={styles.connectAbout}>{about}</EmptyState.Description>}
        </EmptyState.Copy>
        {children}
        {onBack ? (
          <button className={`${styles.more} ${styles.back}`} onClick={onBack} type="button">
            <ArrowBackIcon />
            {t("back")}
          </button>
        ) : null}
      </EmptyState.Body>
    </EmptyState.Root>
  );
}
