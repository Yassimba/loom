import { type Component, Container, Spacer, Text, type TUI } from '@earendil-works/pi-tui';
import { transformMermaid } from '../../../extensions/loom-mermaid/src/markdown.ts';
import type { Item } from '../types.ts';
import {
  AssistantMessageComponent,
  CompactionSummaryMessageComponent,
  getMarkdownTheme,
  keyDisplayText,
  type MarkdownTransformer,
  type SettingsManager,
  theme,
  ToolExecutionComponent,
  UserMessageComponent,
} from './pi.ts';
import { report } from './subagents.ts';
import { line } from './text.ts';
import { type DrawTool, stopToolBox, toolBox, updateToolBox } from './tool.ts';

/** Pi draws a turn's text, thinking and errors from one message; Loom has them as separate rows. */
const reply = (content: object, extra: object = {}) =>
  ({ role: 'assistant', content: [content], stopReason: 'stop', ...extra }) as never;
// Pi trims a reply before drawing it, which hides whether a diagram's newest line is finished. This remembers.
const ended = new WeakMap<AssistantMessageComponent, boolean>();
const mermaid =
  (block: () => AssistantMessageComponent): MarkdownTransformer =>
  (source, context) =>
    context.messageType === 'assistant'
      ? transformMermaid(
          source + (context.isStreaming && ended.get(block()) ? '\n' : ''),
          context.availableWidth,
          context.isStreaming === true,
        )
      : source;
/** What extensions change about how the conversation is drawn. */
export type Drawing = {
  markdown: readonly MarkdownTransformer[];
  tool: DrawTool;
  /** The words in place of hidden thinking. */
  thinkingLabel?: string;
};
function note(text: string, pad: number): Component {
  const block = new Container();
  block.addChild(new Spacer(1));
  block.addChild(new Text(theme.fg('dim', text), pad, 0));
  return block;
}

function message(
  item: Exclude<Item, { kind: 'tool' }>,
  expanded: boolean,
  thinking: boolean,
  settings: SettingsManager,
  drawing: Drawing,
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
          : new AssistantMessageComponent(undefined, false, markdown, '', pad, [
              mermaid(() => block),
              ...drawing.markdown,
            ]);
      ended.set(block, /\n\s*$/.test(text));
      block.updateContent(reply({ type: 'text', text }), item.streaming === true);
      return block;
    }
    case 'thinking':
      return new AssistantMessageComponent(
        reply({ type: 'thinking', thinking: text }),
        !thinking,
        markdown,
        drawing.thinkingLabel ?? `Thinking... (${keyDisplayText('app.thinking.toggle')} to expand)`,
        pad,
        drawing.markdown,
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
      if (item.from?.kind === 'subagent') {
        const block = new Container();
        block.addChild(new Spacer(1));
        block.addChild(new Text(report(item.from.name, item.from.outcome, item.text, expanded), pad, 0));
        return block;
      }
      return new UserMessageComponent(title ? `${title}: ${text}` : text, markdown, pad, drawing.markdown);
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
      block.setExpanded(expanded);
      const row = new Container();
      row.addChild(new Spacer(1));
      row.addChild(block);
      return row;
    }
    case 'note':
      return note(`${title} · ${text}`, pad);
  }
}

/** Whether two versions of a row draw the same. */
const same = (a: Item | undefined, b: Item) =>
  a?.kind === b.kind &&
  a.text === b.text &&
  a.title === b.title &&
  a.streaming === b.streaming &&
  a.tool?.id === b.tool?.id &&
  a.tool?.args === b.tool?.args &&
  a.tool?.result === b.tool?.result &&
  a.tool?.live === b.tool?.live;

/** A conversation in Pi's own blocks. Child `i` draws item `i`; a block is kept for as long as its row lives. */
export class Transcript extends Container {
  #items: readonly Item[] = [];
  #folder = process.cwd();
  #expanded = false;
  #thinking: boolean;
  #hideThinking: boolean;
  #drawing: Drawing = { markdown: [], tool: (_name, base) => base() };
  readonly #tui: TUI;
  readonly #settings: SettingsManager;

  constructor(tui: TUI, settings: SettingsManager) {
    super();
    this.#tui = tui;
    this.#settings = settings;
    this.#hideThinking = settings.getHideThinkingBlock();
    this.#thinking = !this.#hideThinking;
  }

  /** Whether tool output shows in full. */
  get expanded() {
    return this.#expanded;
  }

  show(items: readonly Item[]) {
    this.#draw(items, false);
  }

  /** Draws every row again, for a changed theme. */
  restyle() {
    this.#draw(this.#items, true);
  }

  toggleTools() {
    this.#expanded = !this.#expanded;
    this.restyle();
  }

  toggleThinking() {
    this.#thinking = !this.#thinking;
    this.restyle();
  }

  /** Puts changed settings to work. Thinking keeps the state its key gave it unless its setting changed. */
  applySettings() {
    const hide = this.#settings.getHideThinkingBlock();
    if (hide !== this.#hideThinking) this.#thinking = !hide;
    this.#hideThinking = hide;
    this.#remake();
  }

  /** Draws the conversation as extensions want it from now on. */
  setDrawing(drawing: Partial<Drawing>) {
    const before = this.#drawing;
    this.#drawing = { ...before, ...drawing };
    const parts = Object.keys(drawing) as (keyof Drawing)[];
    if (parts.some((part) => before[part] !== drawing[part])) this.#remake();
  }

  /** The folder tool boxes show and link their paths from. */
  setFolder(folder: string) {
    if (folder === this.#folder) return;
    this.#folder = folder;
    this.#remake();
  }

  /** Ends the timers of running tools. */
  stop() {
    this.#items.forEach((item, i) => {
      if (item.tool?.live) stopToolBox(this.children[i]);
    });
  }

  /** A tool box keeps the folder and settings it was made with. */
  #remake() {
    const items = this.#items;
    this.show([]);
    this.show(items);
  }

  #draw(items: readonly Item[], restyle: boolean) {
    const before = this.#items;
    const blocks = this.children;
    const children = items.map((item, i) =>
      !restyle && same(before[i], item) ? blocks[i] : this.#block(item, before[i], blocks[i], restyle),
    );
    const kept = new Set(children);
    before.forEach((item, i) => {
      if (item.tool?.live && !kept.has(blocks[i])) stopToolBox(blocks[i]);
    });
    this.children = children;
    this.#items = items;
  }

  #block(item: Item, before: Item | undefined, block: Component | undefined, restyle: boolean): Component {
    if (item.kind !== 'tool') {
      const reused = !restyle && before?.kind === 'assistant' ? block : undefined;
      return message(item, this.#expanded, this.#thinking, this.#settings, this.#drawing, reused);
    }
    const lost = before?.tool?.live && !item.tool.live && !item.tool.result;
    if (
      !lost &&
      before?.tool?.id === item.tool.id &&
      before.title === item.title &&
      block instanceof ToolExecutionComponent
    ) {
      if (restyle) block.setExpanded(this.#expanded);
      updateToolBox(block, item.tool);
      return block;
    }
    return toolBox(
      item,
      item.tool,
      this.#expanded,
      this.#tui,
      this.#folder,
      this.#settings,
      this.#drawing.tool,
    );
  }
}
