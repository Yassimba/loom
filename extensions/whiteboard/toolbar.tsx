import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import styles from "./board.module.css";
import { messages } from "./messages.ts";
import { COLOR_NAMES, COLORS, type Color } from "./src/elements.ts";

const TOOLS = [
  { id: "selection", label: "select", key: "V", icon: <path d="M5 3l6 16 2.5-6.5L20 10z" /> },
  {
    id: "hand",
    label: "hand",
    key: "H",
    icon: (
      <path d="M8 12V6a1.5 1.5 0 013 0v5V4.500a1.500 1.500 0 013 0V11V6a1.500 1.500 0 013 0v8a7 7 0 01-7 7c-3 0-4-1.500-6.500-6a1.500 1.500 0 012.500-1.500L8 15" />
    ),
  },
  null,
  {
    id: "note",
    label: "note",
    key: "N",
    icon: (
      <>
        <path d="M4 4h16v10l-6 6H4z" />
        <path d="M20 14h-6v6" />
      </>
    ),
  },
  { id: "text", label: "text", key: "T", icon: <path d="M5 7V5h14v2M12 5v14M9 19h6" /> },
  { id: "rectangle", label: "rectangle", key: "R", icon: <rect x="4" y="5" width="16" height="14" rx="2" /> },
  { id: "ellipse", label: "ellipse", key: "O", icon: <circle cx="12" cy="12" r="8" /> },
  { id: "diamond", label: "diamond", key: "D", icon: <path d="M12 3l9 9-9 9-9-9z" /> },
  { id: "arrow", label: "arrow", key: "A", icon: <path d="M5 19h7V6h7M16 3l3 3-3 3" /> },
  { id: "freedraw", label: "pen", key: "P", icon: <path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3" /> },
  { id: "eraser", label: "eraser", key: "E", icon: <path d="M9 20h11M5 15L14 6l5 5-9 9H8z" /> },
  { id: "frame", label: "frame", key: "F", icon: <path d="M7 3v18M17 3v18M3 7h18M3 17h18" /> },
  {
    id: "image",
    label: "image",
    key: "9",
    icon: (
      <>
        <rect x="4" y="5" width="16" height="14" rx="2" />
        <path d="M4 16l5-5 4 4 2-2 5 4" />
      </>
    ),
  },
  null,
  { id: "laser", label: "laser", key: "K", icon: <path d="M5 19l7-7M14 3v4M21 10h-4M18.500 5.500L16 8M12 5l1 2M19 12l-2-1" /> },
] as const satisfies readonly ({ readonly id: string; readonly label: string; readonly key: string; readonly icon: ReactNode } | null)[];

export type Tool = NonNullable<(typeof TOOLS)[number]>["id"];

export function Toolbar(props: {
  readonly tool: Tool;
  readonly color: Color;
  readonly onPick: (tool: Tool) => void;
  readonly onColor: (color: Color) => void;
}) {
  const { t } = useMessages(messages);
  return (
    <>
      <div className={styles.tools} role="toolbar" aria-label={t("tools")} aria-orientation="vertical">
        {TOOLS.map((one, at) =>
          one === null ? (
            <hr key={at} />
          ) : (
            <button
              key={one.id}
              type="button"
              aria-label={t(one.label)}
              aria-pressed={props.tool === one.id}
              title={`${t(one.label)} (${one.key})`}
              onClick={() => props.onPick(one.id)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                {one.icon}
              </svg>
            </button>
          ),
        )}
      </div>
      {props.tool === "note" && (
        <fieldset className={styles.colors} aria-label={t("noteColor")}>
          {COLOR_NAMES.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={t(color)}
              aria-pressed={props.color === color}
              title={t(color)}
              style={{ background: COLORS[color].fill }}
              onClick={() => props.onColor(color)}
            />
          ))}
        </fieldset>
      )}
    </>
  );
}
