import { Collapsible } from "@earendil-works/elanor-react";
import { ChevronRightIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./beads.module.css";
import { messages } from "./messages.ts";

type FoldProps = {
  readonly title: string;
  /** A symbol before the title. */
  readonly mark?: ReactNode;
  readonly count?: number | string | undefined;
  readonly level: 2 | 3;
  readonly children: ReactNode;
};

export function Fold({ title, mark, count, level, children }: FoldProps) {
  const Heading = `h${level}` as const;
  return (
    <Collapsible.Root render={<section data-fold="" />}>
      <Heading className={styles.heading}>
        <Collapsible.Trigger className={styles.fold}>
          {mark}
          <span>
            {title}
            {count === undefined ? null : <span className={styles.count}> {count}</span>}
          </span>
          <ChevronRightIcon />
        </Collapsible.Trigger>
      </Heading>
      <Collapsible.Panel>{children}</Collapsible.Panel>
    </Collapsible.Root>
  );
}

/** Cuts long content to its first lines, unless only a little would be hidden. */
export function Clamped({ children }: { readonly children: ReactNode }) {
  const { t } = useMessages(messages);
  const [isLong, setIsLong] = useState(false);
  const [all, setAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current || !content.current) return;
    const { current: outer } = box;
    const { current: inner } = content;
    const watch = new ResizeObserver(() => setIsLong(inner.offsetHeight > 1.4 * Number.parseFloat(getComputedStyle(outer).getPropertyValue("--cut-height"))));
    watch.observe(inner);
    // A link that gets the focus may be in the part that is cut off.
    const showAll = () => setAll(true);
    inner.addEventListener("focusin", showAll);
    return () => {
      watch.disconnect();
      inner.removeEventListener("focusin", showAll);
    };
  }, []);
  return (
    <div>
      <div className={styles.clamped} data-cut={isLong && !all ? "" : undefined} ref={box}>
        <div ref={content}>{children}</div>
      </div>
      {isLong ? (
        <button
          aria-expanded={all}
          className={styles.more}
          onClick={() => {
            setAll(!all);
            if (all) box.current?.scrollIntoView({ block: "nearest" });
          }}
          type="button"
        >
          {t(all ? "less" : "moreText")}
        </button>
      ) : null}
    </div>
  );
}
