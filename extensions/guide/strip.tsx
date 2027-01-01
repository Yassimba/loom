import type { ReactNode, Ref } from "react";
import styles from "./guide.module.css";

type StripProps = {
  readonly text: string;
  readonly isDone?: boolean;
  /** News, which can wait: without a box around it. */
  readonly isQuiet?: boolean;
  readonly marker?: Ref<HTMLDivElement>;
  readonly children?: ReactNode;
};

export function Strip({ text, isDone, isQuiet, marker, children }: StripProps) {
  return (
    <div className={styles.strip} data-done={isDone ? "" : undefined} data-guide-strip="" data-quiet={isQuiet ? "" : undefined} ref={marker}>
      <p role="status">{text}</p>
      {children ? <div>{children}</div> : null}
    </div>
  );
}
