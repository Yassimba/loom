import type { ReactNode } from "react";
import type { Group } from "./contract.ts";
import styles from "./mark.module.css";

export function Mark({ group }: { readonly group: Group }) {
  return (
    <svg aria-hidden="true" className={styles.mark} data-group={group} viewBox="0 0 16 16">
      <circle cx="8" cy="8" r="6.25" />
      {SHAPES[group]}
    </svg>
  );
}

const SHAPES: Record<Group, ReactNode> = {
  you: <path d="M8 4.75v3.75M8 11.1v.15" />,
  working: <path d="M8 4.75a3.25 3.25 0 0 1 0 6.5z" data-filled="" />,
  ready: null,
  blocked: <path d="M5.25 8h5.5" />,
  later: null,
  done: <path d="m5.25 8.25 1.9 1.9 3.6-4" />,
};
