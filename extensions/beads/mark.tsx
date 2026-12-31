import type { ReactNode } from "react";
import styles from "./mark.module.css";
import type { Section } from "./src/place.ts";

export function Mark({ group }: { readonly group: Section }) {
  return (
    <svg aria-hidden="true" className={styles.mark} data-group={group} viewBox="0 0 16 16">
      <circle cx="8" cy="8" r="6.25" />
      {SHAPES[group]}
    </svg>
  );
}

const SHAPES: Record<Section, ReactNode> = {
  you: <path d="M8 4.75v3.75M8 11.1v.15" />,
  working: <path d="M8 4.75a3.25 3.25 0 0 1 0 6.5z" data-filled="" />,
  stalled: <path d="M6.4 5.75v4.5M9.6 5.75v4.5" />,
  chats: <path d="M5.25 6.75h5.5M5.25 9.25h3.5" />,
  ready: null,
  blocked: <path d="M5.25 8h5.5" />,
  later: null,
  done: <path d="m5.25 8.25 1.9 1.9 3.6-4" />,
};
