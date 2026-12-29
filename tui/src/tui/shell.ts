import { banner } from '../../../extensions/loom-banner/src/banner.ts';
import { basename } from 'node:path';
import { parseCommand, shellQuoted } from './bash.ts';
import { completion, type Listed, mention, type Sources } from './completion.ts';
import * as system from './desktop.ts';
import { Editor } from './editor.ts';
import { extensionUI } from './extension-ui.ts';
import { keys } from './keys.ts';
import type { Panel } from './panels/panel.ts';
import {
  Container,
  getCapabilities,
  hyperlink,
  Markdown,
  Spacer,
  isKeyRelease,
  setCapabilityOverrides,
  type Keybinding,
  type KeyId,
  matchesKey,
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
import type { ConversationKey } from '@earendil-works/pi-roam/v1/harness';
import type { Subagent, View } from '../types.ts';
import { footer, type FooterInfo } from './footer.ts';
import {
  BashExecutionComponent,
  CompactionStatusIndicator,
  DynamicBorder,
  FooterDataProvider,
  InteractiveThemeController,
  SettingsManager,
  ExtensionSelectorComponent,
  getEditorTheme,
  getMarkdownTheme,
  keyDisplayText,
  theme,
  ThemedText,
  WorkingStatusIndicator,
} from './pi.ts';
import { settingsPanel } from './panels/settings.ts';
import { Subagents } from './subagents.ts';
import { line, reason } from './text.ts';
import { type Drawing, Transcript } from './transcript.ts';

const CHANGELOG = 'https://github.com/Yassimba/loom/blob/main/CHANGELOG.md';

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
  /** The commands `/` offers. */
  commands: readonly Listed[];
  submit: (text: string, mode?: 'steer' | 'followUp') => Promise<void>;
  run: (action: Action) => void;
  /** Shows a subagent's conversation, or the main one. */
  openSubagent?: (conversation?: ConversationKey) => void;
  stopSubagent?: (subagent: Subagent) => void;
  /** What copies pasted files to the machine of the session on screen, whichever is on screen when they arrive. */
  upload?: () => system.Upload;
};
/** What extensions add to the shell. */
export type Additions = Pick<Drawing, 'markdown' | 'tool'> & {
  commands: readonly Listed[];
  shortcuts: ReadonlyMap<KeyId, () => void>;
  /** An error with the name of the extension it came from. */
  named(error: unknown): Error;
};
/** The computer around the terminal: clipboard, $EDITOR, browser, shell and job control. */
export type Desktop = Pick<typeof system, 'paste' | 'copy' | 'external' | 'suspend' | 'open' | 'bash'>;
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

export type Shell = ReturnType<typeof shell>;
export function shell(actions: Actions, desktop: Desktop = system, settings: SettingsManager) {
  const found = (text: string) => theme.bg('searchMatchBg', theme.fg('searchMatchText', text));
  setCapabilityOverrides(settings.getTerminalCapabilityOverrides());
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
  let level = 'off';
  const borderOf = (each: Editor) =>
    each.isCommand ? theme.getBashModeBorderColor() : theme.getThinkingBorderColor(level as never);
  const makeEditor = () => {
    const made = new Editor(tui, getEditorTheme(), keys, {
      paddingX: settings.getEditorPaddingX(),
      autocompleteMaxVisible: settings.getAutocompleteMaxVisible(),
      embedWorkingStatus: true,
    });
    made.borderColor = borderOf(made);
    made.onChange = () => (made.borderColor = borderOf(made));
    made.onSubmit = (text) => submit(text);
    return made;
  };
  let editor = makeEditor();
  const editors = new Map<string, Editor>();
  /** The one on screen joins the others only once its session is made. */
  const allEditors = () => new Set([editor, ...editors.values()]);
  /** When Ctrl+C was pressed lately in a screen that is not Loom's. */
  let clears: number[] = [];
  let lastInterrupt = 0,
    lastEscape = 0;
  const transcript = new Transcript(tui, settings);
  const bottom = new Container();
  const page = new Container();
  const banners: Component = {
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
  };
  const head = new Container();
  head.addChild(banners);
  page.addChild(head);
  page.addChild(transcript);
  const updateBox = new Container();
  page.addChild(updateBox);
  const said = new Container();
  page.addChild(said);
  const commandsOnScreen = new Container();
  commandsOnScreen.addChild(editor.commands);
  page.addChild(commandsOnScreen);
  tui.addChild(page);
  tui.addChild(bottom);
  const scroll = new ScrollView(page, {
    follow: 'end',
    primary: true,
    overscroll: 'chain',
    scrollbar: settings.getFullscreenScrollbar(),
    scrollbarTrackStyle: (text) => theme.fg('scrollbarTrack', text),
    scrollbarThumbStyle: (text) => theme.fg('scrollbarThumb', text),
  });
  if (isViewportTUI(tui))
    tui.setLayoutRoot(
      new VStack([
        { component: scroll, basis: 0, grow: 1, shrink: 1, minSize: 1 },
        { component: bottom, basis: 'auto', grow: 0, shrink: 1, minSize: 1 },
      ]),
    );
  let view: View = { items: [], busy: false, canSend: false, canStop: false };
  let notice = '';
  let title = '';
  let git: FooterDataProvider | undefined;
  const foot = footer(() => (work?.directory && git?.getGitBranch()) || null);
  const footLines: Component = {
    render(width) {
      const pad = settings.getEditorPaddingX();
      return foot.component.render(Math.max(1, width - 2 * pad)).map((row) => ' '.repeat(pad) + row);
    },
    invalidate: () => foot.component.invalidate(),
  };
  /** Where the session works on this computer: nothing when it works elsewhere, and unknown while it opens. */
  let work: { directory?: string } | undefined;
  let closed = false;
  /** The panel open in place of the editor. */
  let panel: { component?: Component; close: () => void; below?: typeof panel } | undefined;
  let working: WorkingStatusIndicator | CompactionStatusIndicator | undefined;
  let shownDoing: unknown[] = [];
  const recalled = new WeakSet<Editor>();
  const subagents = new Subagents({
    open: (conversation) => actions.openSubagent?.(conversation),
    stop: (subagent) => actions.stopSubagent?.(subagent),
    requestRender: () => tui.requestRender(),
  });

  const statusLines = (text: string) => (text ? [new TruncatedText(theme.fg('dim', text), 1)] : []);
  function redraw() {
    if (closed) return;
    // An overlay that closes gives the keys back to the editor it took them from, whose session may be gone.
    const focused = tui.getFocusedComponent();
    if (!panel && focused !== editor && focused instanceof Editor) tui.setFocus(editor);
    if (panel) {
      const { component } = panel;
      if (component) bottom.children = [...statusLines(notice), component];
      tui.requestRender();
      return;
    }
    const doing = view.busy ? (view.compacting ?? 'working') : undefined;
    const { message, indicator, visible } = added.working;
    const look = doing === 'working' ? [doing, message, indicator] : [doing];
    if (look.length !== shownDoing.length || look.some((part, i) => part !== shownDoing[i])) {
      shownDoing = look;
      working?.dispose();
      const colour = (text: string) => editor.borderColor(text);
      working =
        doing === 'working'
          ? new WorkingStatusIndicator(tui, message ?? 'Working', indicator, colour)
          : doing && new CompactionStatusIndicator(tui, doing, colour);
    }
    for (const each of allEditors())
      each.setWorkingStatusIndicator(
        each === editor && (visible || doing !== 'working') ? working : undefined,
      );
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
    head.children = [added.header() ?? banners];
    bottom.children = [
      ...waiting,
      ...statusLines(status),
      ...added.above(),
      subagents.tree,
      editor,
      ...added.below(),
      subagents.list,
      added.footer() ?? footLines,
    ];
    tui.requestRender();
  }

  function say(text: string) {
    notice = line(text);
    redraw();
  }

  function render(next: View) {
    if (closed) return;
    transcript.show(next.items);
    if (next.busy !== view.busy && settings.getShowTerminalProgress()) tui.terminal.setProgress(next.busy);
    view = next;
    foot.usage(next.usage);
    redraw();
  }

  let running: AbortController | undefined;
  function whereItWorks() {
    if (!work) throw Error('This session is still opening. Try again in a moment.');
    return work;
  }
  async function runCommand(command: string, hidden: boolean) {
    if (running) throw Error(`A command is already running. ${keyDisplayText('app.interrupt')} stops it.`);
    const { directory } = whereItWorks();
    if (!directory) throw Error('! runs on this computer, and this session has no folder here.');
    const block = new BashExecutionComponent(command, tui, hidden, settings.getOutputPad());
    block.setExpanded(transcript.expanded);
    running = new AbortController();
    const execution = desktop.bash(command, directory, settings, {
      signal: running.signal,
      onChunk(text) {
        block.appendOutput(text);
        tui.requestRender();
      },
    });
    try {
      await editor.commands.add(block, hidden, execution);
    } finally {
      running = undefined;
    }
  }

  async function submit(text: string, mode?: 'steer' | 'followUp') {
    const source = editor;
    if (!text) return;
    source.addToHistory(text);
    notice = '';
    said.children = [];
    const typed = parseCommand(text);
    try {
      if (typed) await runCommand(typed.command, typed.hidden);
      else await actions.submit(text, mode);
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
  const show: Panel = (make) => (panel ? Promise.resolve(undefined) : showOver(make));
  /** Shows a panel, over the open one when there is one, which comes back after it. */
  const showOver: Panel = (make) => {
    if (closed) return Promise.resolve(undefined);
    return new Promise((resolve, reject) => {
      let finished = false;
      const from = tui.getFocusedComponent();
      const finish = (result?: Parameters<typeof resolve>[0]) => {
        if (finished) return;
        finished = true;
        if (panel === mine) {
          panel = mine.below;
          const overlay = from && !(from instanceof Editor) && tui.hasOverlay() ? from : undefined;
          tui.setFocus(panel?.component ?? overlay ?? editor);
        } else
          for (let each = panel; each; each = each.below) if (each.below === mine) each.below = mine.below;
        redraw();
        resolve(result);
      };
      const mine: NonNullable<typeof panel> = { close: () => finish(), below: panel };
      panel = mine;
      try {
        mine.component = make(tui, finish as never);
      } catch (error) {
        reject(error);
        finish();
        return;
      }
      if (panel !== mine) return;
      tui.setFocus(mine.component);
      redraw();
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

  /** Something Loom has to say, in the conversation as Pi's own answers to commands are, until the next thing sent or another session. */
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

  function tellUpdate(version: string) {
    const border = () => new DynamicBorder((text) => theme.fg('warning', text));
    const muted = (text: string) => theme.fg('muted', text);
    const words = () => {
      const url = theme.fg('accent', CHANGELOG);
      return [
        theme.bold(theme.fg('warning', 'Update Available')),
        muted(`New version ${version} is available. Run `) + theme.fg('accent', 'loom update'),
        muted('Changelog: ') + (getCapabilities().hyperlinks ? hyperlink(url, CHANGELOG) : url),
      ].join('\n');
    };
    updateBox.children = [new Spacer(1), border(), new ThemedText(words, 1, 0), border()];
    tui.requestRender();
  }

  function toggleTools() {
    transcript.toggleTools();
    for (const each of allEditors()) each.commands.setExpanded(transcript.expanded);
    tui.requestRender();
  }

  function attempt(work: () => string | void | Promise<string | void>) {
    new Promise<string | void>((resolve) => resolve(work())).then(
      (done) => done && say(done),
      (error) => say(reason(error)),
    );
  }

  async function copyReply() {
    const reply = view.items.findLast((item) => item.kind === 'assistant' && !item.streaming);
    if (!reply) return 'No reply to copy yet';
    await desktop.copy(reply.text);
    return 'Copied the last reply';
  }

  /** Puts changed settings to work, all but `tuiMode`, which picks the kind of screen at the start. */
  function applySettings() {
    tui.setShowHardwareCursor(settings.getShowHardwareCursor());
    tui.setClearOnShrink(settings.getClearOnShrink());
    scroll.setScrollbar(settings.getFullscreenScrollbar());
    if (tui instanceof TuiAltScreen) {
      tui.setCopyOnSelect(settings.getFullscreenCopyOnSelect());
      tui.setWheelScrollLines(settings.getFullscreenWheelScrollLines());
    }
    for (const each of allEditors()) {
      each.setPaddingX(settings.getEditorPaddingX());
      each.setAutocompleteMaxVisible(settings.getAutocompleteMaxVisible());
    }
    transcript.applySettings();
    if (settings.getTuiMode() !== (fullscreen ? 'fullscreen' : 'regular'))
      say('Restart Loom for the other screen mode');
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
    // An overlay of an extension has the keyboard to itself, as a panel has.
    const focused = tui.getFocusedComponent();
    if (focused && focused !== editor) {
      // It hears these too, but may not know what to do with them.
      if (keys.matches(data, 'app.clear')) {
        const now = Date.now();
        clears = [...clears.filter((at) => now - at < 1000), now];
        if (clears.length >= 3) {
          clears = [];
          setImmediate(added.closeScreens);
        }
      }
      return;
    }
    if (panel || (editor.isShowingAutocomplete() && keys.matches(data, 'tui.select.cancel'))) return;
    if (!editor.isShowingAutocomplete() && subagents.handleKey(data, !editor.getText()))
      return { consume: true };
    const extra = [...additions.shortcuts].find(([key]) => matchesKey(data, key))?.[1];
    if (extra) {
      extra();
      return { consume: true };
    }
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
    else if (keys.matches(data, 'app.interrupt') && running) running.abort();
    else if (action) {
      notice = '';
      actions.run(action);
    } else if (keys.matches(data, 'app.tools.expand')) {
      toggleTools();
    } else if (keys.matches(data, 'app.thinking.toggle')) {
      transcript.toggleThinking();
      tui.requestRender();
    } else if (keys.matches(data, 'app.message.followUp')) {
      const text = editor.getExpandedText().trim();
      if (text) {
        editor.setText('');
        void submit(text, 'followUp');
      }
    } else if (keys.matches(data, 'app.clipboard.pasteImage'))
      attempt(async () => {
        const into = editor;
        const upload = whereItWorks().directory === undefined ? actions.upload?.() : undefined;
        if (upload) say('Pasting…');
        const pasted = await desktop.paste(upload);
        if ('text' in pasted) into.insertTextAtCursor(pasted.text);
        else {
          const { line: row, col } = into.getCursor();
          const before = into.getLines()[row].slice(0, col);
          const words = pasted.files.map(into.isCommand ? shellQuoted : mention);
          into.insertTextAtCursor((/\S$/.test(before) ? ' ' : '') + words.join(' ') + ' ');
        }
        say('');
      });
    else if (keys.matches(data, 'app.message.copy'))
      attempt(async () => {
        if (tui instanceof TuiAltScreen && tui.hasActiveSelection()) {
          await tui.copyActiveSelectionToClipboard();
          return;
        }
        return copyReply();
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
    // Windows has no job control, and Pi gives this action no key there.
    else if (process.platform !== 'win32' && keys.matches(data, 'app.suspend'))
      attempt(() => desktop.suspend(release()));
    else if (!keys.matches(data, 'app.interrupt') || !escaped()) return;
    return { consume: true };
  });

  function paintBorders() {
    for (const each of allEditors()) each.borderColor = borderOf(each);
  }
  const themes = new InteractiveThemeController(tui, {
    getSettingsManager: () => settings,
    showError: say,
    onChanged() {
      // The theme may still be on its way when Loom closes, and drawing would start the tools' timers again.
      if (closed) return;
      paintBorders();
      transcript.restyle();
      redraw();
    },
  });
  /** What the editor on screen completes to. */
  let completes: Sources | undefined;
  let additions: Additions = {
    commands: [],
    shortcuts: new Map(),
    named: (error) => Error(reason(error)),
    markdown: [],
    tool: (_name, base) => base(),
  };
  const complete = () =>
    editor.setAutocompleteProvider(
      added.complete(completion([...actions.commands, ...additions.commands], completes)),
    );
  const added = extensionUI({
    tui,
    settings,
    themes,
    footer: foot,
    editor: () => editor,
    show: showOver,
    say,
    broke: (error) => say(reason(additions.named(error))),
    tell,
    thinkingLabel: (thinkingLabel) => transcript.setDrawing({ thinkingLabel }),
    toolsExpanded(expanded = transcript.expanded) {
      if (expanded !== transcript.expanded) toggleTools();
      return expanded;
    },
    changed: redraw,
    completionsChanged: complete,
    retitle: () => tui.terminal.setTitle(title),
  });
  complete();
  tui.setFocus(editor);
  redraw();
  tui.start();
  themes.applyFromSettings();

  return {
    extensions: {
      context: added.context,
      reset: added.reset,
      add(next: Additions) {
        additions = next;
        transcript.setDrawing({ markdown: next.markdown, tool: next.tool });
        complete();
        redraw();
      },
      contextUsage: foot.contextUsage,
      queued: () => !!view.queued?.length,
    },
    /**
     * Shows a conversation's own editor. An editor used before there was one goes to the first conversation shown.
     * Without `sources` the session is still opening.
     */
    target(id: string | undefined, sources?: Sources) {
      const taken = [...editors.values()].includes(editor);
      const typing = !tui.getFocusedComponent() || tui.getFocusedComponent() === editor;
      const next = (id !== undefined && editors.get(id)) || (taken ? makeEditor() : editor);
      if (next !== editor) said.children = [];
      editor = next;
      if (id !== undefined) editors.set(id, editor);
      commandsOnScreen.children = [editor.commands];
      completes = sources;
      complete();
      work = sources && { directory: sources.directory };
      const directory = sources?.directory;
      if (directory && git) git.setCwd(directory);
      else if (directory) {
        git = new FooterDataProvider(directory);
        git.onBranchChange(redraw);
      }
      if (sources) transcript.setFolder(directory ?? process.cwd());
      if (!panel && typing) tui.setFocus(editor);
      redraw();
    },
    draft(text: string) {
      if (!editor.getText()) editor.setText(text);
      else editor.addToHistory(text);
      redraw();
    },
    /** The session's subagents, and which one's conversation is on screen. */
    subagents: (all: Subagent[], viewed?: ConversationKey) => subagents.show(all, viewed),
    /** What the commands in the session on screen printed, for its next message. */
    commandOutput: () => editor.commands.output(),
    /** Gives the editor on screen what was said in its conversation before, once, for the Up key. */
    recall(said: string[]) {
      if (recalled.has(editor)) return;
      recalled.add(editor);
      for (const text of said) editor.addToHistory(text);
    },
    /** Puts text back in front of whatever is being typed, losing neither: in conversation `id`, or on screen. */
    restore(text: string, id?: string) {
      const into = (id !== undefined && editors.get(id)) || editor;
      into.setText([text, into.getExpandedText()].filter(Boolean).join('\n\n'));
      redraw();
    },
    /** Copies the last reply. Answers what to say about it. */
    copyReply,
    /** Pi's settings screen. Settles when it closes. */
    settings: (autoCompact: { on: boolean; change: (on: boolean) => void }) =>
      show<void>((_, finish) =>
        settingsPanel(settings, themes, autoCompact, applySettings, () => finish(undefined)),
      ),
    submit,
    render,
    choose,
    tell,
    tellUpdate,
    show,
    /** How many rows the screen has, for Pi's pickers that size themselves. */
    rows: () => tui.terminal.rows,
    status: say,
    footer(info: FooterInfo) {
      foot.info(info);
      const now = line(['loom', info.name, basename(info.folder)].filter(Boolean).join(' - '));
      if (now !== title) tui.terminal.setTitle((title = now));
      level = (info.reasoning && info.thinking) || 'off';
      paintBorders();
      redraw();
    },
    close() {
      if (closed) return;
      closed = true;
      added.reset();
      while (panel) panel.close();
      running?.abort();
      subagents.close();
      working?.dispose();
      git?.dispose();
      themes.dispose();
      if (view.busy && settings.getShowTerminalProgress()) tui.terminal.setProgress(false);
      transcript.stop();
      const hint = settings.getFullscreenExitOutput() === 'resume-hint';
      // Without the layout, which fits the screen, the whole conversation is left in the shell.
      if (isViewportTUI(tui) && !hint) tui.setLayoutRoot(undefined);
      tui.stop({ preserveScreen: isViewportTUI(tui) && hint });
    },
  };
}
