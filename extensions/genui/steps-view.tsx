import { IconButton, SegmentedControl } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { ChevronLeftIcon, ChevronRightIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useState } from "react";
import { markColors } from "./contract.ts";
import type { RendererProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./steps.module.css";
import type { Legend, Steps } from "./steps.ts";

export function StepsView({ parameters: { steps, step, look = "tabs" }, set }: RendererProps<Static<typeof Steps.parameters>, undefined>) {
  const { t } = useMessages(messages);
  // Without a $step, the steps still work by themselves.
  const [own, setOwn] = useState(0);
  const at = placeOf(steps, step ?? own);
  const go = (to: number) => {
    setOwn(to);
    set("step", to);
  };
  const now = steps[at]!;
  if (look === "list")
    return (
      <ol className={styles.list} data-genui-steps>
        {steps.map(({ title, text }, index) => (
          <li key={index}>
            <button aria-current={index === at ? "step" : undefined} className={styles.step} onClick={() => go(index)} type="button">
              <strong>{title}</strong>
              {text && <span className={styles.text}>{text}</span>}
            </button>
          </li>
        ))}
      </ol>
    );
  if (look === "player")
    return (
      <div className={styles.player} data-genui-steps>
        <IconButton aria-label={t("stepBack")} disabled={at === 0} hierarchy="secondary" onClick={() => go(at - 1)}>
          <ChevronLeftIcon />
        </IconButton>
        <p aria-live="polite" className={styles.now}>
          <strong>
            {t("stepOf", at + 1, steps.length)} {now.title}
          </strong>
          {now.text && <span className={styles.text}>{now.text}</span>}
        </p>
        <IconButton aria-label={t("stepNext")} disabled={at === steps.length - 1} hierarchy="secondary" onClick={() => go(at + 1)}>
          <ChevronRightIcon />
        </IconButton>
      </div>
    );
  return (
    <div className={styles.tabs} data-genui-steps>
      <SegmentedControl.Root aria-label={t("steps")} onValueChange={([next]) => next !== undefined && go(Number(next))} value={[String(at)]}>
        {steps.map(({ title }, index) => (
          <SegmentedControl.Item key={index} value={String(index)}>
            {title}
          </SegmentedControl.Item>
        ))}
      </SegmentedControl.Root>
      {now.text && (
        <p aria-live="polite" className={styles.now}>
          {now.text}
        </p>
      )}
    </div>
  );
}

export function LegendView({ parameters: { steps, step = 0 } }: RendererProps<Static<typeof Legend.parameters>, undefined>) {
  const { marks = [], notes = [] } = steps[placeOf(steps, step)]!;
  if (marks.length + notes.length === 0) return null;
  return (
    <div className={styles.legend}>
      {marks.length > 0 && (
        <ul className={styles.marks}>
          {marks.map(({ color, label }, index) => (
            <li key={index}>
              <i style={markOf(color)} />
              {label}
            </li>
          ))}
        </ul>
      )}
      {notes.length > 0 && (
        <ol className={styles.notes}>
          {notes.map(({ title, text }, index) => (
            <li key={index}>
              <b>{index + 1}</b>
              <span>
                {title}
                {text && <span className={styles.text}>{text}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const placeOf = (steps: readonly unknown[], step: number) => Math.min(Math.max(Math.round(step) || 0, 0), steps.length - 1);
const markOf = (color: keyof typeof markColors) => ({ "--light": markColors[color][0], "--dark": markColors[color][1] }) as CSSProperties;
