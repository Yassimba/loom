import { Button, ButtonLink } from "@earendil-works/elanor-react";
import type { Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Held, useAction, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./automations.module.css";
import type { AutomationId, AutomationKind, Run } from "./contract.ts";
import { messages } from "./messages.ts";
import { momentText, planText, useNow } from "./words.ts";

export const READ = ["task", "check", "when", "paused", "nextAt", "runs"] as const;

export type AutomationProps = {
  readonly workspace: WorkspaceId;
  readonly thing: AutomationId;
  readonly held: Held<typeof AutomationKind.contract, typeof READ>;
};

/** One automation: when it runs and what you can do with it, what came of it, and what it is told. */
export function Automation({ workspace, thing, held, name }: AutomationProps & { readonly name: string }) {
  const { t } = useMessages(messages);
  const links = useLinks();
  const now = useNow();
  const { task, check, when, paused, nextAt, runs } = held.data;
  const edit = held.can.edit;
  const action = useAction(edit);
  const [copied, setCopied] = useState<"copied" | "copiedLocal">();
  const over = when.kind === "once" && nextAt === 0 && !paused;
  const state = paused ? t("paused") : over ? t("done") : nextAt === 0 ? undefined : t("next", momentText(nextAt, now));
  return (
    <article className={styles.automation}>
      <header className={styles.head}>
        <h1 className={styles.title}>{name}</h1>
        <p className={styles.plan}>
          {planText(when, t)}
          {state === undefined ? null : <span className={styles.quiet}>{state}</span>}
        </p>
        <div className={styles.actions}>
          {edit === undefined ? null : (
            <Button disabled={action.pending} hierarchy="secondary" onClick={() => void action.run((ctx) => edit.runNow({}, ctx))}>
              {t("runNow")}
            </Button>
          )}
          {edit === undefined || over ? null : (
            <Button
              disabled={action.pending}
              hierarchy="tertiary"
              onClick={() => void action.run((ctx) => (paused ? edit.resume({}, ctx) : edit.pause({}, ctx)))}
            >
              {paused ? t("resume") : t("pause")}
            </Button>
          )}
          {edit === undefined || when.kind !== "webhook" ? null : (
            <Button
              disabled={action.pending}
              hierarchy="tertiary"
              onClick={() =>
                void action.run(async (ctx) => {
                  const address = await edit.address({}, ctx);
                  await navigator.clipboard.writeText(address.url);
                  setCopied(address.public ? "copied" : "copiedLocal");
                })
              }
            >
              {t("copyAddress")}
            </Button>
          )}
          <ButtonLink hierarchy="tertiary" href={links.href({ kind: "workspace", workspace })}>
            {t("openChat")}
          </ButtonLink>
        </div>
        <div aria-live="polite" className={styles.quiet}>
          {copied === undefined ? null : t(copied)}
        </div>
        <ErrorLine text={action.error} />
      </header>

      <section>
        <h2 className={styles.heading}>{t("runs")}</h2>
        {runs.length === 0 ? <p className={styles.quiet}>{t("noRuns")}</p> : null}
        <ul className={styles.list}>
          {runs.map((run) => (
            <li className={styles.run} key={run.run}>
              <RunText run={run} />
              <time className={styles.when} dateTime={new Date(run.startedAt).toISOString()}>
                {momentText(run.startedAt, now)}
              </time>
              {run.state === "failed" && edit !== undefined ? (
                <Button
                  className={styles.again}
                  disabled={action.pending}
                  hierarchy="secondary"
                  onClick={() => void action.run((ctx) => edit.again({ run: run.run }, ctx))}
                >
                  {t("tryAgain")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className={styles.heading}>{t("task")}</h2>
        <p className={styles.prose}>{task}</p>
        {check === "" ? null : (
          <>
            <h3 className={styles.heading}>{t("check")}</h3>
            <pre className={styles.code}>{check}</pre>
          </>
        )}
        {edit === undefined ? null : (
          <p className={`${styles.quiet} ${styles.foot}`}>
            {t("changeByAsking")} <a href={links.href({ kind: "thing", workspace, thing }, { kind: "settings" })}>{t("settings")}</a>
          </p>
        )}
      </section>
    </article>
  );
}

/** What came of a run: its report, or in a word why there is none. */
function RunText({ run }: { readonly run: Static<typeof Run> }) {
  const { t } = useMessages(messages);
  const states = { checking: t("checking"), working: t("working"), done: t("finished"), quiet: t("quiet"), skipped: t("skipped"), failed: t("failed") };
  if (run.state === "done" && run.text !== "") return <p className={styles.report}>{run.text}</p>;
  return (
    <p className={styles.report} data-state={run.state}>
      <span className={styles.state}>{states[run.state]}</span>
      {run.text === "" ? null : `: ${run.text}`}
    </p>
  );
}
