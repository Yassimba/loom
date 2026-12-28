import { transformMermaid } from '../../../extensions/loom-mermaid/src/markdown.ts';
import { banner } from '../../../extensions/loom-banner/src/banner.ts';
import { completion } from './completion.ts';
import * as system from './desktop.ts';
import { Editor } from './editor.ts';
import { keys } from './keys.ts';
import type { Panel } from './panel.ts';
import type { Skill } from '../roam/skills.ts';
import {
  Container,
  Markdown,
  Spacer,
  isKeyRelease,
  type Keybinding,
  ProcessTerminal,
  Text,
  TruncatedText,
  truncateToWidth,
  TuiAltScreen,
  TuiMainScreen,
  isViewportTUI,
  ScrollView,
  type ScrollViewScrollbar,
  VStack,
  type Component,
} from '@earendil-works/pi-tui';
import type { Item, View } from '../types.ts';
import { footer, type FooterInfo } from './footer.ts';
import {
  AssistantMessageComponent,
  CompactionStatusIndicator,
  CompactionSummaryMessageComponent,
  CustomEditor,
  DynamicBorder,
  FooterDataProvider,
  InteractiveThemeController,
  SettingsManager,
  ExtensionSelectorComponent,
  getEditorTheme,
  getMarkdownTheme,
  keyDisplayText,
  theme,
  ToolExecutionComponent,
  UserMessageComponent,
  WorkingStatusIndicator,
} from './pi.ts';
import { line, reason } from './text.ts';
import { stopToolBox, toolBox, updateToolBox } from './tool.ts';

/** Pi draws a turn's text, thinking and errors from one message; Loom has them as separate rows. */
const reply = (content: object, extra: object = {}) =>
  ({ role: 'assistant', content: [content], stopReason: 'stop', ...extra }) as never;
// Pi trims a reply before drawing it, which hides whether a diagram's newest line is finished. This remembers.
const ended = new WeakMap<AssistantMessageComponent, boolean>();
const mermaid = (block: () => AssistantMessageComponent) => [
  (source: string, context: { availableWidth: number; isStreaming?: boolean; messageType: string }) =>
    context.messageType === 'assistant'
      ? transformMermaid(
          source + (context.isStreaming && ended.get(block()) ? '\n' : ''),
          context.availableWidth,
          context.isStreaming === true,
        )
      : source,
];
function note(text: string, pad: number): Component {
  const block = new Container();
  block.addChild(new Spacer(1));
  block.addChild(new Text(theme.fg('dim', text), pad, 0));
  return block;
}

function message(
  item: Exclude<Item, { kind: 'tool' }>,
  tools: boolean,
  thinking: boolean,
  settings: SettingsManager,
  lastFramesBlock?: Component,
): Component {
  const pad = settings.getOutputPad();
  const markdown = { ...getMarkdownTheme(), codeBlockIndent: settings.getCodeBlockIndent() };
  const title = line(item.title || '');
  const text = item.text.split(/\r?\n/).map(line).join('\n');
  switch (item.kind) {
    case 'assistant': {
      const block: AssistantMessageComponent =
        lastFramesBlock instanceof AssistantMessageComponent
          ? lastFramesBlock
          : new AssistantMessageComponent(undefined, false, markdown, '', pad, mermaid(() => block) as never);
      ended.set(block, /\n\s*$/.test(text));
      block.updateContent(reply({ type: 'text', text }), item.streaming === true);
      return block;
    }
    case 'thinking':
      return new AssistantMessageComponent(
        reply({ type: 'thinking', thinking: text }),
        !thinking,
        markdown,
        `Thinking... (${keyDisplayText('app.thinking.toggle')} to expand)`,
        pad,
      );
    case 'error':
      return new AssistantMessageComponent(
        reply({ type: 'text', text: '' }, { stopReason: 'error', errorMessage: text }),
        false,
        markdown,
        '',
        pad,
      );
    case 'user':
      return new UserMessageComponent(title ? `${title}: ${text}` : text, markdown, pad);
    case 'compaction': {
      // Pi's block names how much was compacted; without that number it would claim zero.
      if (!item.tokens) return note('Context compacted', pad);
      const block = new CompactionSummaryMessageComponent(
        {
          role: 'compactionSummary',
          summary: text,
          tokensBefore: item.tokens,
          timestamp: 0,
        },
        markdown,
        pad,
      );
      block.setExpanded(tools);
      const row = new Container();
      row.addChild(new Spacer(1));
      row.addChild(block);
      return row;
    }
    case 'note':
      return note(`${title} · ${text}`, pad);
  }
}

export type Action =
  | 'abort'
  | 'quit'
  | 'resume'
  | 'new'
  | 'tree'
  | 'model'
  | 'next-model'
  | 'previous-model'
  | 'cycle-thinking'
  | 'dequeue';
type Actions = {
  submit: (text: string, mode?: 'steer' | 'followUp') => Promise<void>;
  run: (action: Action) => void;
};
/** The Mac around the terminal: clipboard, $EDITOR and job control. */
export type Desktop = Pick<typeof system, 'paste' | 'copy' | 'external' | 'suspend' | 'open'>;
const shortcuts: [Keybinding, Action][] = [
  ['app.model.select', 'model'],
  ['app.session.resume', 'resume'],
  ['app.session.new', 'new'],
  ['app.session.tree', 'tree'],
  ['app.thinking.cycle', 'cycle-thinking'],
  ['app.model.cycleForward', 'next-model'],
  ['app.model.cycleBackward', 'previous-model'],
  ['app.message.dequeue', 'dequeue'],
];

export function shell(actions: Actions, desktop: Desktop = system, settings: SettingsManager) {
  const found = (text: string) => theme.bg('searchMatchBg', theme.fg('searchMatchText', text));
  const fullscreen = settings.getTuiMode() === 'fullscreen';
  const cursor = settings.getShowHardwareCursor();
  const tui = fullscreen
    ? new TuiAltScreen(new ProcessTerminal(), cursor, undefined, {
        searchMatchStyle: (text) => theme.underline(found(text)),
        searchCurrentMatchStyle: (text) => theme.bold(theme.inverse(found(text))),
        searchNavigationButtonStyle: (text, hovered) => (hovered ? theme.underline(text) : text),
        scrollToEndIndicator: () =>
          theme.bg(
            'selectedBg',
            theme.fg('text', ` ↓ Jump to latest message · ${keyDisplayText('tui.altScreen.bottom')} `),
          ),
        openUrl: (url) => desktop.open(url),
        copyOnSelect: settings.getFullscreenCopyOnSelect(),
        wheelScrollLines: settings.getFullscreenWheelScrollLines(),
        async copySelection(text) {
          try {
            await desktop.copy(text);
            return true;
          } catch (error) {
            return reason(error);
          }
        },
      })
    : new TuiMainScreen(new ProcessTerminal(), cursor);
  tui.setClearOnShrink(settings.getClearOnShrink());
  const pad = settings.getEditorPaddingX();
  let level = 'off';
  const makeEditor = () => {
    const made = new Editor(tui, getEditorTheme(), keys, {
      paddingX: pad,
      autocompleteMaxVisible: settings.getAutocompleteMaxVisible(),
      embedWorkingStatus: true,
    });
    made.borderColor = theme.getThinkingBorderColor(level as never);
    made.onSubmit = (text) => submit(text);
    return made;
  };
  let editor = makeEditor();
  editor.setAutocompleteProvider(completion([]));
  const editors = new Map<string, CustomEditor>();
  let lastInterrupt = 0,
    lastEscape = 0;
  const transcript = new Container();
  const bottom = new Container();
  const page = new Container();
  page.addChild({
    render: (width) => [
      '',
      ...banner(
        width,
        theme.bold('Loom'),
        [
          theme.bold('Loom'),
          theme.fg('muted', 'Pi Roam in your terminal.'),
          '',
          `${theme.bold('/hotkeys')} ${theme.fg('dim', 'List the shortcuts.')}`,
        ],
        (row, columns) => truncateToWidth(row, columns, ''),
      ),
      '',
    ],
    invalidate() {},
  });
  page.addChild(transcript);
  const said = new Container();
  page.addChild(said);
  tui.addChild(page);
  tui.addChild(bottom);
  if (isViewportTUI(tui))
    tui.setLayoutRoot(
      new VStack([
        {
          component: new ScrollView(page, {
            follow: 'end',
            primary: true,
            overscroll: 'chain',
            scrollbar: settings.getFullscreenScrollbar(),
            scrollbarTrackStyle: (text) => theme.fg('scrollbarTrack', text),
            scrollbarThumbStyle: (text) => theme.fg('scrollbarThumb', text),
          }),
          basis: 0,
          grow: 1,
          shrink: 1,
          minSize: 1,
        },
        { component: bottom, basis: 'auto', grow: 0, shrink: 1, minSize: 1 },
      ]),
    );
  let view: View = { items: [], busy: false, canSend: false, canStop: false };
  let notice = '';
  let git: FooterDataProvider | undefined;
  const foot = footer(() => (local && git?.getGitBranch()) || null);
  const footLines: Component = {
    render: (width) =>
      foot.component.render(Math.max(1, width - 2 * pad)).map((row) => ' '.repeat(pad) + row),
    invalidate: () => foot.component.invalidate(),
  };
  let tools = false,
    thinking = !settings.getHideThinkingBlock(),
    local = false,
    cwd = process.cwd(),
    closed = false;
  let cancel: (() => void) | undefined;
  let working: WorkingStatusIndicator | CompactionStatusIndicator | undefined;

  function redraw() {
    if (closed) return;
    if (cancel) {
      tui.requestRender();
      return;
    }
    const kind = !view.busy ? undefined : view.compacting ? 'compaction' : 'working';
    if (working?.kind !== kind) {
      working?.dispose();
      const colour = (text: string) => editor.borderColor(text);
      working =
        kind === 'working'
          ? new WorkingStatusIndicator(tui, 'Working', undefined, colour)
          : kind && new CompactionStatusIndicator(tui, 'manual', colour);
    }
    for (const each of new Set([editor, ...editors.values()]))
      each.setWorkingStatusIndicator(each === editor ? working : undefined);
    const status = [notice, !view.canSend && !view.busy && 'Read only'].filter(Boolean).join(' · ');
    const waiting = view.queued?.length
      ? [
          new Spacer(1),
          ...view.queued.map(
            (q) =>
              new TruncatedText(
                theme.fg('dim', `${q.mode === 'steer' ? 'Steering' : 'Follow-up'}: ${line(q.text)}`),
                1,
                0,
              ),
          ),
          new TruncatedText(
            theme.fg('dim', `↳ ${keyDisplayText('app.message.dequeue')} to edit all queued messages`),
            1,
            0,
          ),
        ]
      : [];
    bottom.children = [
      ...waiting,
      ...(status ? [new TruncatedText(theme.fg('dim', status), 1)] : []),
      editor,
      footLines,
    ];
    tui.requestRender();
  }

  function say(text: string) {
    notice = line(text);
    redraw();
  }

  function render(next: View, refresh = false) {
    if (closed) return;
    const previous = transcript.children;
    const children = next.items.map((item, i) => {
      const old = view.items[i];
      if (
        !refresh &&
        old?.kind === item.kind &&
        old.text === item.text &&
        old.title === item.title &&
        old.streaming === item.streaming &&
        old.tool?.id === item.tool?.id &&
        old.tool?.args === item.tool?.args &&
        old.tool?.result === item.tool?.result &&
        old.tool?.live === item.tool?.live
      )
        return previous[i];
      if (item.kind !== 'tool')
        return message(
          item,
          tools,
          thinking,
          settings,
          !refresh && old?.kind === 'assistant' ? previous[i] : undefined,
        );
      const box = previous[i];
      const lost = old?.tool?.live && !item.tool.live && !item.tool.result;
      if (
        !lost &&
        old?.tool?.id === item.tool.id &&
        old.title === item.title &&
        box instanceof ToolExecutionComponent
      ) {
        if (refresh) box.setExpanded(tools);
        updateToolBox(box, item.tool);
        return box;
      }
      return toolBox(item, item.tool, tools, tui, cwd, settings.getOutputPad());
    });
    const kept = new Set(children);
    view.items.forEach((item, i) => {
      if (item.tool?.live && !kept.has(previous[i])) stopToolBox(previous[i]);
    });
    transcript.children = children;
    if (next.busy !== view.busy && settings.getShowTerminalProgress()) tui.terminal.setProgress(next.busy);
    view = next;
    foot.usage(next.usage);
    redraw();
  }

  /** A tool box keeps the folder it was made with, for the paths it shows and links. */
  function remakeToolBoxes() {
    const shown = view;
    render({ ...view, items: [] });
    render(shown);
  }

  async function submit(text: string, mode?: 'steer' | 'followUp') {
    const source = editor;
    if (!text) return;
    source.addToHistory(text);
    notice = '';
    try {
      await actions.submit(text, mode);
    } catch (error) {
      if (closed) return;
      notice = line(reason(error));
      if (!source.getText()) source.setText(text);
      else {
        source.addToHistory(text);
        notice += ' · Up for failed draft';
      }
    }
    redraw();
  }

  /** Shows one of Pi's panels in place of the editor until it finishes. One at a time: a second answers nothing. */
  const show: Panel = (make) => {
    if (closed || cancel) return Promise.resolve(undefined);
    return new Promise((resolve) => {
      const finish = (result?: Parameters<typeof resolve>[0]) => {
        cancel = undefined;
        tui.setFocus(editor);
        redraw();
        resolve(result);
      };
      cancel = () => finish();
      const panel = make(tui, finish as never);
      bottom.children = [panel];
      tui.setFocus(panel);
      tui.requestRender();
    });
  };

  /** Pi's own question box: a title and a few options. Answers the option's place, or nothing on Escape. */
  function choose(title: string, options: string[]): Promise<number | undefined> {
    const safe = options.map(line);
    return show<number>(
      (tui, finish) =>
        new ExtensionSelectorComponent(
          line(title),
          safe,
          (option) => finish(safe.indexOf(option)),
          () => finish(),
          { tui },
        ),
    );
  }

  /** Something Loom has to say, in the conversation as Pi's own answers to commands are, until the session changes. */
  function tell(title: string, markdown: string) {
    said.children = [
      new DynamicBorder(),
      new Text(theme.bold(theme.fg('accent', line(title))), 1, 0),
      new Spacer(1),
      new Markdown(markdown, 1, 1, getMarkdownTheme()),
      new DynamicBorder(),
    ];
    tui.requestRender();
  }

  function attempt(work: () => string | void | Promise<string | void>) {
    new Promise<string | void>((resolve) => resolve(work())).then(
      (done) => done && say(done),
      (error) => say(reason(error)),
    );
  }

  /** Gives the terminal to another program. Answers how to take it back. */
  function release() {
    tui.stop();
    let returned = false;
    return () => {
      if (returned || closed) return;
      returned = true;
      tui.start();
      tui.requestRender(true);
    };
  }

  /** Escape twice on an empty editor opens the conversation. Pi can fork there too; Roam has no forks. Answers whether it did. */
  function escaped() {
    if (view.busy || editor.getText().trim() || settings.getDoubleEscapeAction() === 'none') return false;
    const twice = Date.now() - lastEscape < 500;
    lastEscape = twice ? 0 : Date.now();
    if (twice) actions.run('tree');
    return twice;
  }

  tui.addInputListener((data) => {
    if (isKeyRelease(data)) return;
    if (data.startsWith('\x1b[200~') && data.endsWith('\x1b[201~')) {
      const paste = data.slice(6, -6).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '');
      return { data: '\x1b[200~' + paste + '\x1b[201~' };
    }
    if (cancel || (editor.isShowingAutocomplete() && keys.matches(data, 'tui.select.cancel'))) return;
    const action = shortcuts.find(([binding]) => keys.matches(data, binding))?.[1];
    if (keys.matches(data, 'app.clear')) {
      if (editor.getText()) {
        editor.setText('');
        tui.requestRender();
      } else if (Date.now() - lastInterrupt < 500) actions.run('quit');
      else {
        lastInterrupt = Date.now();
        say(`Press ${keyDisplayText('app.clear')} again to exit`);
      }
    } else if (keys.matches(data, 'app.exit') && !editor.getText()) actions.run('quit');
    else if (keys.matches(data, 'app.interrupt') && view.busy && view.canStop) actions.run('abort');
    else if (action) {
      notice = '';
      actions.run(action);
    } else if (keys.matches(data, 'app.tools.expand')) {
      tools = !tools;
      render(view, true);
    } else if (keys.matches(data, 'app.thinking.toggle')) {
      thinking = !thinking;
      render(view, true);
    } else if (keys.matches(data, 'app.message.followUp')) {
      const text = editor.getExpandedText().trim();
      if (text) {
        editor.setText('');
        void submit(text, 'followUp');
      }
    } else if (keys.matches(data, 'app.clipboard.pasteImage'))
      attempt(async () => {
        const into = editor;
        into.insertTextAtCursor(await desktop.paste(local));
        tui.requestRender();
      });
    else if (keys.matches(data, 'app.message.copy'))
      attempt(async () => {
        if (tui instanceof TuiAltScreen && tui.hasActiveSelection()) {
          await tui.copyActiveSelectionToClipboard();
          return;
        }
        const reply = view.items.findLast((item) => item.kind === 'assistant' && !item.streaming);
        if (!reply) return 'No reply to copy yet';
        await desktop.copy(reply.text);
        return 'Copied the last reply';
      });
    else if (keys.matches(data, 'app.editor.external'))
      attempt(async () => {
        const from = editor;
        const back = release();
        try {
          from.setText(await desktop.external(from.getExpandedText(), settings.getExternalEditorCommand()));
        } finally {
          back();
        }
      });
    else if (keys.matches(data, 'app.suspend')) attempt(() => desktop.suspend(release()));
    else if (!keys.matches(data, 'app.interrupt') || !escaped()) return;
    return { consume: true };
  });
  tui.setFocus(editor);
  redraw();
  tui.start();

  function paintBorders() {
    const colour = theme.getThinkingBorderColor(level as never);
    for (const each of [editor, ...editors.values()]) each.borderColor = colour;
  }
  const themes = new InteractiveThemeController(tui, {
    getSettingsManager: () => settings,
    showError: say,
    onChanged() {
      paintBorders();
      render(view, true);
    },
  });
  themes.applyFromSettings();

  return {
    /** Shows a conversation's own editor. An editor used before there was one goes to the first conversation shown. */
    target(id: string | undefined, skills: Skill[] = [], directory?: string) {
      const taken = [...editors.values()].includes(editor);
      const next = (id !== undefined && editors.get(id)) || (taken ? makeEditor() : editor);
      if (next !== editor) said.children = [];
      editor = next;
      if (id !== undefined) editors.set(id, editor);
      editor.setAutocompleteProvider(completion(skills, directory));
      local = directory !== undefined;
      if (directory && git) git.setCwd(directory);
      else if (directory) {
        git = new FooterDataProvider(directory);
        git.onBranchChange(redraw);
      }
      const folder = directory ?? process.cwd();
      if (folder !== cwd) {
        cwd = folder;
        remakeToolBoxes();
      }
      if (!cancel) tui.setFocus(editor);
      redraw();
    },
    draft(text: string) {
      if (!editor.getText()) editor.setText(text);
      else editor.addToHistory(text);
      redraw();
    },
    /** Puts text back in front of whatever is being typed, losing neither. */
    restore(text: string) {
      editor.setText([text, editor.getExpandedText()].filter(Boolean).join('\n\n'));
      redraw();
    },
    submit,
    render,
    choose,
    tell,
    show,
    /** How many rows the screen has, for Pi's pickers that size themselves. */
    rows: () => tui.terminal.rows,
    status: say,
    footer(info: FooterInfo) {
      foot.info(info);
      level = (info.reasoning && info.thinking) || 'off';
      paintBorders();
      redraw();
    },
    close() {
      if (closed) return;
      closed = true;
      cancel?.();
      working?.dispose();
      git?.dispose();
      themes.dispose();
      if (view.busy && settings.getShowTerminalProgress()) tui.terminal.setProgress(false);
      view.items.forEach((item, i) => {
        if (item.tool?.live) stopToolBox(transcript.children[i]);
      });
      tui.stop(
        fullscreen && settings.getFullscreenExitOutput() === 'resume-hint'
          ? { preserveScreen: true }
          : undefined,
      );
    },
  };
}
