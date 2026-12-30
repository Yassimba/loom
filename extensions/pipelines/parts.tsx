// What the lists, the pipelines and the heat map are all made of.
import { CheckIcon, CloseIcon, OpenInNewIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CSSProperties, ReactNode } from "react";
import type { RunState } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./pipelines.module.css";
import { siteOf, type T } from "./words.ts";

/** Each state has a shape of its own; that of a running job fills up. */
export function Mark({ state, done }: { readonly state: RunState; readonly done: number }) {
  return (
    <span aria-hidden="true" className={styles.state} data-state={state} style={{ "--done": `${Math.round(done * 360)}deg` } as CSSProperties}>
      {state === "passed" ? <CheckIcon /> : state === "failed" || state === "allowed" ? <CloseIcon /> : null}
    </span>
  );
}

export const stateText = (state: RunState, t: T) => t(state === "failed" ? "stateFailed" : state === "running" ? "isRunning" : state);

export function More({ onClick, children }: { readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <button className={styles.more} onClick={onClick} type="button">
      {children}
    </button>
  );
}

/** To GitLab or GitHub. `about` says what it opens, for what the words don't: without any it is only an icon. */
export function Out({ href, about, children }: { readonly href: string; readonly about?: string; readonly children?: ReactNode }) {
  const { t } = useMessages(messages);
  return (
    <a
      aria-label={children === undefined ? about : undefined}
      className={styles.quietLink}
      href={href}
      rel="noreferrer"
      target="_blank"
      title={about ?? t("openAt", siteOf(href.replace("https://", "")))}
    >
      {children}
      <OpenInNewIcon />
    </a>
  );
}
