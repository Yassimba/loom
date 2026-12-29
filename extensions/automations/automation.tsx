import { Button, PageHeader } from "@earendil-works/elanor-react";
import type { Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Held, useAction, useLinks, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./automations.module.css";
import type { AutomationId, AutomationKind, Run } from "./contract.ts";
import { DaysAxis, DaysChart, daysText } from "./days.tsx";
import { EditAutomation } from "./form.tsx";
import { messages } from "./messages.ts";
import { planOf } from "./src/when.ts";
import { momentText, planText, useNow } from "./words.ts";

export const READ = ["task", "check", "when", "paused", "nextAt", "runs", "days", "planned"] as const;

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
  const { task, check, when, paused, nextAt, runs, days, planned } = held.data;
  const edit = held.can.edit;
  const action = useAction(edit);
  const [copied, setCopied] = useState<"copied" | "copiedLocal">();
  const sheet = useSheet();
  const over = when.kind === "once" && nextAt === 0 && !paused;
  // "Every day at 8" says when the next one is; "Every 6 hours" doesn't.
  const told = when.kind !== "cron" || planOf(when.cron).kind === "days";
  const state = paused ? t("paused") : over ? t("finished") : told || nextAt === 0 ? undefined : t("next", momentText(nextAt, now));
  return (
    <article className={styles.automation}>
      <PageHeader.Root>
        <PageHeader.Row>
          <PageHeader.Title level={1}>{name}</PageHeader.Title>
          {edit === undefined ? null : (
            <PageHeader.Actions className={styles.actions}>
              {over ? null : (
                <Button
                  disabled={action.pending}
                  hierarchy="tertiary"
                  onClick={() => void action.run((ctx) => (paused ? edit.resume({}, ctx) : edit.pause({}, ctx)))}
                >
                  {paused ? t("resume") : t("pause")}
                </Button>
              )}
              <Button hierarchy="tertiary" onClick={() => sheet.open("edit")}>
                {t("edit")}
              </Button>
              <Button disabled={action.pending} hierarchy="secondary" onClick={() => void action.run((ctx) => edit.runNow({}, ctx))}>
                {t("runNow")}
              </Button>
            </PageHeader.Actions>
          )}
        </PageHeader.Row>
        <PageHeader.Description className={styles.quiet}>
          {[planText(when, now, t), state].filter((part) => part !== undefined).join(" · ")}
        </PageHeader.Description>
        <ErrorLine text={action.error} />
      </PageHeader.Root>

      <div>
        <DaysAxis now={now} t={t} />
        <DaysChart big days={days} now={now} planned={planned} t={t} />
        <span className={styles.hidden}>{daysText(days, now, t)}</span>
      </div>

      <div className={styles.sides}>
        <section>
          <h2 className={styles.hidden}>{t("runs")}</h2>
          {runs.length === 0 ? <p className={styles.quiet}>{t("noRuns")}</p> : null}
          <ul className={styles.list}>
            {runs.map((run) => (
              <li className={styles.run} key={run.run}>
                <time className={styles.when} data-state={run.state} dateTime={new Date(run.startedAt).toISOString()}>
                  {momentText(run.startedAt, now)}
                </time>
                <RunText run={run} />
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

        <aside className={styles.aside}>
          <section>
            <h2 className={styles.heading}>{t("task")}</h2>
            <p className={styles.prose}>{task}</p>
          </section>
          {check === "" ? null : (
            <section>
              <h2 className={styles.heading}>{t("check")}</h2>
              <pre className={styles.code}>{check}</pre>
            </section>
          )}
          {edit === undefined || when.kind !== "webhook" ? null : (
            <section>
              <Button
                disabled={action.pending}
                hierarchy="secondary"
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
              <p aria-live="polite" className={styles.quiet}>
                {copied === undefined ? null : t(copied)}
              </p>
            </section>
          )}
          <section className={styles.links}>
            <a href={links.href({ kind: "workspace", workspace })}>{t("openChat")}</a>
            {edit === undefined ? null : <a href={links.href({ kind: "thing", workspace, thing }, { kind: "settings" })}>{t("settings")}</a>}
          </section>
        </aside>
      </div>
      {sheet.isOpen("edit") && edit !== undefined ? (
        <EditAutomation automation={{ name, task, check, when }} edit={edit} onClose={sheet.close} thing={thing} workspace={workspace} />
      ) : null}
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
