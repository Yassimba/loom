// Edits a changed file in its diff, with CodeMirror's merge view. What is typed is kept until it is saved or dropped.
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { HighlightStyle, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { unifiedMergeView } from "@codemirror/merge";
import { EditorState, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, keymap, lineNumbers } from "@codemirror/view";
import { Button } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { useAction, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { tags } from "@lezer/highlight";
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import styles from "./code-view.module.css";
import { messages } from "./messages.ts";
import { type Draft, DraftSlot } from "./own.web.ts";
import { Note } from "./parts.tsx";
import { hasMixedLineEndings } from "./src/rows.ts";

const LANGUAGES: readonly (readonly [RegExp, () => Extension])[] = [
  [/\.[cm]?tsx?$/i, () => javascript({ typescript: true })],
  [/\.([cm]?jsx?|json)$/i, () => javascript({ jsx: true })],
  [/\.css$/i, css],
  [/\.html?$/i, html],
  [/\.mdx?$/i, markdown],
  [/\.pyi?$/i, python],
];
const editorLanguage = (path: string) =>
  path.endsWith(".tsx") ? javascript({ typescript: true, jsx: true }) : (LANGUAGES.find(([name]) => name.test(path))?.[1]() ?? []);

const color = (name: string) => `var(--semantic-color-text-code-${name})`;
const COLORS = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: color("keyword") },
  { tag: [tags.string, tags.regexp, tags.special(tags.string)], color: color("string") },
  { tag: [tags.comment, tags.meta], color: color("comment") },
  { tag: [tags.punctuation, tags.bracket, tags.operator], color: color("punctuation") },
]);

const fill = (name: string) => `var(--semantic-color-background-fill-secondary-${name})`;
const marked = (name: string) => `color-mix(in srgb, var(--semantic-color-text-${name}) 25%, transparent)`;
const LOOK = EditorView.theme({
  "&": { height: "100%", color: "var(--semantic-color-text-primary)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { font: "var(--semantic-typography-code-secondary)" },
  // iOS zooms the page in on a field with smaller text.
  "@media (pointer: coarse)": { ".cm-scroller": { fontSize: "16px" } },
  ".cm-content": { caretColor: "var(--semantic-color-text-primary)", minHeight: "100%", tabSize: "2" },
  ".cm-gutters": { background: "var(--semantic-color-background-primary)", color: "var(--semantic-color-text-secondary)", border: "0" },
  ".cm-cursor": { borderLeftColor: "var(--semantic-color-text-primary)" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { background: `${fill("information")} !important` },
  "&.cm-merge-b .cm-changedLine, .cm-inlineChangedLine": { background: fill("positive") },
  ".cm-deletedChunk": { background: fill("negative"), paddingLeft: "6px" },
  "&.cm-merge-b .cm-changedText": { background: marked("positive") },
  ".cm-deletedChunk .cm-deletedText, .cm-deletedLine del": { background: marked("negative"), textDecoration: "none" },
  ".cm-collapsedLines": { background: fill("neutral"), color: "var(--semantic-color-text-secondary)", font: "var(--semantic-typography-ui-tertiary)" },
});

export type EditorProps = {
  readonly path: string;
  readonly slot: string;
  /** The file before the change: what the diff compares with. */
  readonly original: string;
  readonly draft: Draft;
  readonly save: (draft: Draft, ctx: Context) => Promise<"saved" | "changedMeanwhile">;
  /** The file as it is on disk now. */
  readonly reread: (ctx: Context) => Promise<string>;
  readonly onDone: () => void;
};

export function Editor({ path, slot, original, draft, save, reread, onDone }: EditorProps) {
  const { t } = useMessages(messages);
  const action = useAction();
  const [, keep] = usePageSlot(DraftSlot, slot);
  const holder = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const [isStale, setStale] = useState(false);
  const [isMixed, setMixed] = useState(false);
  const textNow = () => view.current?.state.sliceDoc() ?? draft.text;
  const store = async (was: string) => {
    const text = textNow();
    const saved = await action.run((ctx) => save({ was, text }, ctx));
    if (saved.kind !== "done") return;
    setStale(saved.value === "changedMeanwhile");
    if (saved.value === "changedMeanwhile") return;
    const since = view.current?.state.sliceDoc();
    if (since === text) return close();
    // Someone typed on while it was saved, or left: then what they typed is kept already.
    keep((kept) => {
      const typed = since ?? kept?.text ?? text;
      return typed === text ? null : { was: text, text: typed };
    });
    if (since === undefined) onDone();
  };
  const saveFromKeys = useEffectEvent(() => void store(draft.was));
  const leave = useEffectEvent(() => {
    const text = textNow();
    keep(text === draft.was ? null : { was: draft.was, text });
  });
  // Made once: a new draft gets a new editor.
  const start = useEffectEvent((shadow: ShadowRoot) => {
    // Saving would change lines that nobody touched.
    if (hasMixedLineEndings(draft.text)) return setMixed(true);
    const separator = draft.text.includes("\r\n") ? "\r\n" : "\n";
    const state = EditorState.create({
      doc: draft.text,
      extensions: [
        EditorState.lineSeparator.of(separator),
        lineNumbers(),
        history(),
        drawSelection(),
        indentOnInput(),
        keymap.of([
          {
            key: "Mod-s",
            preventDefault: true,
            run: () => {
              saveFromKeys();
              return true;
            },
          },
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.lineWrapping,
        editorLanguage(path),
        syntaxHighlighting(COLORS),
        unifiedMergeView({ original, mergeControls: false, collapseUnchanged: { margin: 3, minSize: 6 } }),
        EditorView.contentAttributes.of({ "aria-label": t("editing", path), autocapitalize: "off", spellcheck: "false" }),
        LOOK,
      ],
    });
    view.current = new EditorView({ state, parent: shadow, root: shadow });
    view.current.focus();
  });
  useLayoutEffect(() => {
    const element = holder.current;
    if (!element) return;
    // The page forbids style elements. In a shadow root CodeMirror uses style sheets instead.
    start(element.shadowRoot ?? element.attachShadow({ mode: "open" }));
    return () => {
      if (!view.current) return;
      leave();
      view.current.destroy();
      view.current = undefined;
    };
  }, []);
  /** Without the editor there is nothing left to keep. */
  const close = () => {
    view.current?.destroy();
    view.current = undefined;
    keep(null);
    onDone();
  };
  const overwrite = async () => {
    const now = await action.run(reread);
    if (now.kind === "done") await store(now.value);
  };
  return (
    <>
      {isMixed ? <Note>{t("mixedLineEndings")}</Note> : null}
      <div className={styles.editor} data-code-view-editor="" hidden={isMixed} ref={holder} />
      <div className={styles.ask}>
        <span className={styles.asked} role="status">
          {action.error ?? (isStale ? t("changedMeanwhile") : undefined)}
        </span>
        <Button disabled={action.pending} hierarchy="secondary" onClick={close}>
          {t(isStale ? "takeTheirs" : "cancel")}
        </Button>
        {isMixed ? null : (
          <Button disabled={action.pending} onClick={() => void (isStale ? overwrite() : store(draft.was))}>
            {t(isStale ? "keepMine" : "save")}
          </Button>
        )}
      </div>
    </>
  );
}
