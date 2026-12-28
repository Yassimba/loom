import { transformMermaid } from '../../../extensions/loom-mermaid/src/markdown.ts';
import { banner } from '../../../extensions/loom-banner/src/banner.ts';
import { completion } from './completion.ts';
import * as system from './desktop.ts';
import { Editor } from './editor.ts';
import { type Binding, keyName, manager, pressed } from './keys.ts';
import type { Panel } from './dialog.ts';
import type { Skill } from '../roam/skills.ts';
import {
  Container,
  Markdown,
  Spacer,
  isKeyRelease,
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
  type WheelScrollLines,
  type Component,
} from '@earendil-works/pi-tui';
import {
  AssistantMessageComponent,
  CompactionSummaryMessageComponent,
  ExtensionSelectorComponent,
  CustomEditor,
  getMarkdownTheme,
  ToolExecutionComponent,
  UserMessageComponent,
} from '@earendil-works/pi-coding-agent';
import type { Item, View } from '../types.ts';
import { footer, type FooterInfo } from './footer.ts';
import {
  CompactionStatusIndicator,
  DynamicBorder,
  getEditorTheme,
  theme,
  WorkingStatusIndicator,
} from './theme.ts';
import { line } from './text.ts';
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
/** One row of dim text under a blank line, for what Pi has no block of its own for. */
function note(text: string): Component {
  const block = new Container();
  block.addChild(new Spacer(1));
  block.addChild(new Text(theme.fg('dim', text), 1, 0));
  return block;
}

/** A row in stock Pi's own blocks and theme. `old` is the row's block from the last frame, reused while it streams. */
function message(item: Item, tools: boolean, thinking: boolean, old?: Component): Component {
  const title = line(item.title || '');
  const text = item.text.split(/\r?\n/).map(line).join('\n');
  switch (item.kind) {
    case 'assistant': {
      const block: AssistantMessageComponent =
        old instanceof AssistantMessageComponent
          ? old
          : new AssistantMessageComponent(
              undefined,
              false,
              getMarkdownTheme(),
              '',
              1,
              mermaid(() => block) as never,
            );
      ended.set(block, /\n\s*$/.test(text));
      block.updateContent(reply({ type: 'text', text }), item.streaming === true);
      return block;
    }
    case 'thinking':
      return new AssistantMessageComponent(
        reply({ type: 'thinking', thinking: text }),
        !thinking,
        getMarkdownTheme(),
        `Thinking... (${keyName('app.thinking.toggle')} to expand)`,
        1,
      );
    case 'error':
      return new AssistantMessageComponent(
        reply({ type: 'text', text: '' }, { stopReason: 'error', errorMessage: text }),
      );
    case 'user':
      return new UserMessageComponent(title ? `${title}: ${text}` : text);
    case 'compaction': {
      // Pi's block names how much was compacted; without that number it would claim zero.
      if (!item.tokens) return note('Context compacted');
      const block = new CompactionSummaryMessageComponent({
        role: 'compactionSummary',
        summary: text,
        tokensBefore: item.tokens,
        timestamp: 0,
      });
      block.setExpanded(tools);
      const row = new Container();
      row.addChild(new Spacer(1));
      row.addChild(block);
      return row;
    }
    case 'tool':
      // A note such as a compaction; real tool calls have Pi's own boxes.
      if (tools) return note(`${title || 'Tool'}\n${text}`);
      return note(`${title || 'Tool'}${item.title === 'Context' ? ' · ' + text : ''}`);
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
/** How the screen should behave, from the person's Pi settings. */
export type Look = {
  /** Whether thinking starts unfolded (`hideThinkingBlock`). */
  thinking: boolean;
  /** Pi's fullscreen mode (`tuiMode`), with its scrollbar, copy-on-select and wheel settings. */
  fullscreen?: {
    scrollbar?: ScrollViewScrollbar;
    copyOnSelect?: boolean;
    wheelScrollLines?: WheelScrollLines;
    /** Leave the shell as it was on exit, instead of printing the conversation into it as Pi does by default. */
    leaveNothing?: boolean;
  };
};

const shortcuts: [Binding, Action][] = [
  ['app.model.select', 'model'],
  ['app.session.resume', 'resume'],
  ['app.session.new', 'new'],
  ['app.session.tree', 'tree'],
  ['app.thinking.cycle', 'cycle-thinking'],
  ['app.model.cycleForward', 'next-model'],
  ['app.model.cycleBackward', 'previous-model'],
  ['app.message.dequeue', 'dequeue'],
];

export function shell(actions: Actions, desktop: Desktop = system, look: Look = { thinking: false }) {
  const found = (text: string) => theme.bg('searchMatchBg', theme.fg('searchMatchText', text));
  // Fullscreen is Pi's own: the transcript scrolls inside the screen, with search, selection and a scrollbar.
  const tui = look.fullscreen
    ? new TuiAltScreen(new ProcessTerminal(), undefined, undefined, {
        searchMatchStyle: (text) => theme.underline(found(text)),
        searchCurrentMatchStyle: (text) => theme.bold(theme.inverse(found(text))),
        searchNavigationButtonStyle: (text, hovered) => (hovered ? theme.underline(text) : text),
        scrollToEndIndicator: () =>
          theme.bg(
            'selectedBg',
            theme.fg('text', ` ↓ Jump to latest message · ${keyName('tui.altScreen.bottom')} `),
          ),
        openUrl: (url) => desktop.open(url),
        copyOnSelect: look.fullscreen.copyOnSelect,
        wheelScrollLines: look.fullscreen.wheelScrollLines ?? 'auto',
        async copySelection(text) {
          try {
            await desktop.copy(text);
            return true;
          } catch (error) {
            return error instanceof Error ? error.message : String(error);
          }
        },
      })
    : new TuiMainScreen(new ProcessTerminal());
  // As in Pi, the editor's border says how hard the model is thinking.
  let border = theme.getThinkingBorderColor('off');
  const makeEditor = () => {
    // Pi's own editor: it carries the working spinner in its top border.
    const made = new Editor(tui, getEditorTheme(), manager as never, {
      paddingX: 1,
      embedWorkingStatus: true,
    });
    made.borderColor = border;
    return made;
  };
  let editor = makeEditor();
  editor.setAutocompleteProvider(completion([]));
  const editors = new Map<string, CustomEditor>();
  let lastInterrupt = 0;
  const transcript = new Container();
  const bottom = new Container();
  const page = new Container(); // what scrolls: the banner, then the conversation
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
            scrollbar: look.fullscreen?.scrollbar ?? 'auto',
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
  const foot = footer();
  // Pi's footer starts at the edge; the editor's text starts one column in.
  const footLines: Component = {
    render: (width) => foot.component.render(Math.max(1, width - 2)).map((row) => ' ' + row),
    invalidate: () => foot.component.invalidate(),
  };
  let tools = false,
    thinking = look.thinking,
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
    // Pi's spinner sits in the editor's border while the agent works, in the border's own colour.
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
    // Pi's pending area: what waits for the agent, and how to take it back.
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
            theme.fg('dim', `↳ ${keyName('app.message.dequeue')} to edit all queued messages`),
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
      if (!item.tool)
        return message(
          item,
          tools,
          thinking,
          !refresh && old?.kind === 'assistant' ? previous[i] : undefined,
        );
      const box = previous[i];
      const lost = old?.tool?.live && !item.tool.live && !item.tool.result; // ended without a result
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
      return toolBox(item, item.tool, tools, tui, cwd);
    });
    const kept = new Set(children);
    view.items.forEach((item, i) => {
      if (item.tool?.live && !kept.has(previous[i])) stopToolBox(previous[i]);
    });
    transcript.children = children;
    view = next;
    foot.usage(next.usage);
    redraw();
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
      notice = line(error instanceof Error ? error.message : String(error));
      if (!source.getText()) source.setText(text);
      else {
        source.addToHistory(text);
        notice += ' · Up for failed draft';
      }
    }
    redraw();
  }
  editor.onSubmit = (text) => submit(text);

  /** Shows `rows` under the transcript until `finish` puts the editor back. */
  function open<T>(start: (finish: (result?: T) => void) => Component) {
    if (closed || cancel) return Promise.resolve(undefined);
    return new Promise<T | undefined>((resolve) => {
      function finish(result?: T) {
        cancel = undefined;
        tui.setFocus(editor);
        redraw();
        resolve(result);
      }
      cancel = () => finish();
      tui.setFocus(start(finish));
    });
  }

  const show: Panel = (make) =>
    open((finish) => {
      const panel = make(tui, finish);
      bottom.children = [panel];
      tui.requestRender();
      return panel;
    });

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

  /** Runs something that touches the Mac and reports why it failed instead of crashing the screen. */
  function attempt(work: () => string | void | Promise<string | void>) {
    const failed = (error: unknown) => say(error instanceof Error ? error.message : String(error));
    try {
      void Promise.resolve(work()).then((done) => done && say(done), failed);
    } catch (error) {
      failed(error);
    }
  }

  /** Hands the terminal to another program, then takes it back and repaints. */
  function away(work: (back: () => void) => void) {
    let returned = false;
    const back = () => {
      if (returned || closed) return;
      returned = true;
      tui.start();
      tui.requestRender(true);
    };
    tui.stop();
    try {
      work(back);
    } catch (error) {
      back();
      throw error;
    }
  }

  tui.addInputListener((data) => {
    if (isKeyRelease(data)) return;
    if (data.startsWith('\x1b[200~') && data.endsWith('\x1b[201~')) {
      const paste = data.slice(6, -6).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '');
      return { data: '\x1b[200~' + paste + '\x1b[201~' };
    }
    // A picker, a prompt and the completion menu own every key while they are open.
    if (cancel || (editor.isShowingAutocomplete() && pressed(data, 'tui.select.cancel'))) return;
    const action = shortcuts.find(([binding]) => pressed(data, binding))?.[1];
    if (pressed(data, 'app.clear')) {
      if (editor.getText()) {
        editor.setText('');
        tui.requestRender();
      } else if (Date.now() - lastInterrupt < 500) actions.run('quit');
      else {
        lastInterrupt = Date.now();
        say(`Press ${keyName('app.clear')} again to exit`);
      }
    } else if (pressed(data, 'app.exit') && !editor.getText()) actions.run('quit');
    else if (pressed(data, 'app.interrupt') && view.busy && view.canStop) actions.run('abort');
    else if (action) {
      notice = ''; // an earlier refusal no longer describes what is on screen
      actions.run(action);
    } else if (pressed(data, 'app.tools.expand')) {
      tools = !tools;
      render(view, true);
    } else if (pressed(data, 'app.thinking.toggle')) {
      thinking = !thinking;
      render(view, true);
    } else if (pressed(data, 'app.message.followUp')) {
      const text = editor.getExpandedText().trim();
      if (text) {
        editor.setText('');
        void submit(text, 'followUp');
      }
    } else if (pressed(data, 'app.clipboard.pasteImage'))
      attempt(async () => {
        const into = editor;
        into.insertTextAtCursor(await desktop.paste(local));
        tui.requestRender();
      });
    else if (pressed(data, 'app.message.copy'))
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
    else if (pressed(data, 'app.editor.external'))
      attempt(() =>
        away((back) => {
          editor.setText(desktop.external(editor.getExpandedText()));
          back();
        }),
      );
    else if (pressed(data, 'app.suspend')) attempt(() => away((back) => desktop.suspend(back)));
    else return;
    return { consume: true };
  });
  tui.setFocus(editor);
  redraw();
  tui.start();

  return {
    target(id: string, skills: Skill[] = [], directory?: string) {
      if (editors.get(id) !== editor) said.children = [];
      editor = editors.get(id) ?? makeEditor();
      editors.set(id, editor);
      editor.setAutocompleteProvider(completion(skills, directory));
      editor.onSubmit = (text) => submit(text);
      local = directory !== undefined;
      const folder = directory ?? process.cwd();
      if (folder !== cwd) {
        cwd = folder;
        // Tool boxes show and link paths relative to the folder, fixed when they are made.
        const shown = view;
        render({ ...view, items: [] });
        render(shown);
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
      border = theme.getThinkingBorderColor(((info.reasoning && info.thinking) || 'off') as never);
      for (const each of [editor, ...editors.values()]) each.borderColor = border;
      redraw();
    },
    close() {
      if (closed) return;
      closed = true;
      cancel?.();
      working?.dispose();
      view.items.forEach((item, i) => {
        if (item.tool?.live) stopToolBox(transcript.children[i]);
      });
      tui.stop(look.fullscreen?.leaveNothing ? { preserveScreen: true } : undefined);
    },
  };
}
