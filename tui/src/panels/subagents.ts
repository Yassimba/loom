import type { ConversationKey } from '@earendil-works/pi-roam/v1/harness';
import {
  type Component,
  getKeybindings,
  type Keybinding,
  type TuiMouseEvent,
  type TuiMouseEventResult,
  truncateToWidth,
  visibleWidth,
} from '@earendil-works/pi-tui';
import type { Subagent } from '../types.ts';
import { theme } from '../pi.ts';
import { line } from '../text.ts';

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
/** How many rows the list shows at once, and how many lines the tree may take. */
const LIST_ROWS = 5;
const TREE_LINES = 12;
/** How long one that has ended stays, in milliseconds. */
const LINGER = 4000;
const TICK = 100;

const DOING: Record<string, string> = {
  read: 'reading',
  bash: 'running command',
  edit: 'editing',
  write: 'writing',
  grep: 'searching',
  find: 'finding files',
  ls: 'listing',
  codemode: 'running a script',
};

function activity({ step }: Subagent) {
  if (step?.kind === 'compacting') return 'compacting…';
  if (step?.kind !== 'tools' || !step.names.length) return 'thinking…';
  const counts = new Map<string, number>();
  for (const name of step.names) counts.set(DOING[name] ?? name, (counts.get(DOING[name] ?? name) ?? 0) + 1);
  return [...counts].map(([doing, count]) => (count > 1 ? `${doing} ×${count}` : doing)).join(', ') + '…';
}

function tokensOf({ usage }: Subagent) {
  const count = usage ? usage.input + usage.output + usage.cacheWrite : 0;
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  return count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);
}

/** How long it ran. Empty for one that was not seen running. */
function elapsed({ state, startedAt, endedAt }: Subagent) {
  if (state !== 'running' && endedAt === undefined) return '';
  const seconds = Math.max(0, Math.round(((endedAt ?? Date.now()) - startedAt) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m${seconds % 60}s`;
}

function mark(state: Subagent['state']) {
  if (state === 'answered') return theme.fg('success', '✓');
  return state === 'failed' ? theme.fg('error', '✗') : theme.fg('dim', '■');
}

/** What a subagent sent back when it ended: its first line, or all of it. */
export function report(name: string, outcome: Subagent['state'], text: string, whole: boolean) {
  const lines = text.trim().split('\n').map(line);
  const shown = whole ? lines : [lines[0], ...(lines.length > 1 ? [`… ${lines.length - 1} more`] : [])];
  return [
    `${mark(outcome)} ${theme.bold(line(name))} ${theme.fg('dim', outcome)}`,
    ...shown.map((each, i) => theme.fg('dim', `${i ? '    ' : ' ⎿  '}${each}`)),
  ].join('\n');
}

/** `right` at the edge; `left` is what a narrow screen cuts. */
function aligned(left: string, right: string, width: number) {
  const cut = truncateToWidth(left, Math.max(0, width - visibleWidth(right) - 1));
  const gap = Math.max(1, width - visibleWidth(cut) - visibleWidth(right));
  return truncateToWidth(cut + ' '.repeat(gap) + right, width);
}

type Actions = {
  /** Shows a subagent's conversation, or the main one. */
  open(conversation?: ConversationKey): void;
  stop(subagent: Subagent): void;
  requestRender(): void;
};

/**
 * The subagents of the session on screen, as the pi-subagents package shows them in Pi: above the editor a tree of
 * what each is doing, and below it a list to open or stop one. Here a subagent opens as the conversation on screen.
 */
export class Subagents {
  readonly #actions: Actions;
  #all: Subagent[] = [];
  /** The conversation on screen, when it is not the main one. */
  #viewed: ConversationKey | undefined;
  /** What the keys are on in the list. Undefined while keys go to the editor. */
  #selected: ConversationKey | 'main' | undefined;
  /** The one `x` was pressed on once. */
  #stopping: ConversationKey | undefined;
  #ticking: NodeJS.Timeout | undefined;
  #rowAtLine: (number | undefined)[] = [];

  constructor(actions: Actions) {
    this.#actions = actions;
  }

  show(all: Subagent[], viewed: ConversationKey | undefined) {
    this.#all = all;
    this.#viewed = viewed;
    this.#tick();
    this.#actions.requestRender();
  }

  close() {
    if (this.#ticking) clearInterval(this.#ticking);
    this.#ticking = undefined;
  }

  /** Redraws while a clock or a spinner moves, or one that ended is about to go. */
  #tick() {
    const moving = this.#all.some((one) => one.state === 'running' || this.#lingers(one));
    if (!moving) this.close();
    else
      this.#ticking ??= setInterval(() => {
        this.#tick();
        this.#actions.requestRender();
      }, TICK);
  }

  #lingers({ endedAt }: Subagent) {
    return endedAt !== undefined && Date.now() - endedAt < LINGER;
  }

  get #listed() {
    return this.#all.filter(
      (one) => one.state === 'running' || this.#lingers(one) || one.conversation === this.#viewed,
    );
  }

  /** Takes the keys that move in the list. They reach it from an empty editor. Answers whether it took this one. */
  handleKey(data: string, editorIsEmpty: boolean): boolean {
    const listed = this.#listed;
    const pressed = (binding: Keybinding) => getKeybindings().matches(data, binding);
    if (this.#selected === undefined) {
      if (!editorIsEmpty) return false;
      if (this.#viewed !== undefined && pressed('app.interrupt')) {
        this.#actions.open();
        return true;
      }
      if (!listed.length || !(pressed('tui.select.down') || pressed('tui.editor.cursorLeft'))) return false;
      this.#select('main');
      return true;
    }
    // One that left the list takes the selection back to `main`.
    const at = listed.findIndex((one) => one.conversation === this.#selected);
    const subagent = listed[at];
    const to = (index: number) => this.#select(listed[index]?.conversation ?? 'main');
    if (data === 'x' && subagent?.state === 'running') {
      if (this.#stopping === subagent.conversation) this.#actions.stop(subagent);
      this.#stopping = this.#stopping === subagent.conversation ? undefined : subagent.conversation;
      this.#actions.requestRender();
      return true;
    }
    if (pressed('tui.select.down')) to(Math.min(listed.length - 1, at + 1));
    else if (pressed('tui.select.up')) at < 0 ? this.#select(undefined) : to(at - 1);
    else if (pressed('tui.select.cancel')) this.#select(undefined);
    else if (pressed('tui.select.confirm')) this.#open(subagent);
    else {
      this.#select(undefined);
      return false;
    }
    return true;
  }

  #select(selected: ConversationKey | 'main' | undefined) {
    this.#selected = selected;
    this.#stopping = undefined;
    this.#actions.requestRender();
  }

  #open(subagent: Subagent | undefined) {
    this.#select(undefined);
    if (subagent?.conversation !== this.#viewed) this.#actions.open(subagent?.conversation);
  }

  /** What each is doing. One that ended stays while others still work. */
  readonly tree: Component = {
    render: (width) => {
      const running = this.#all.filter((one) => one.state === 'running');
      const since = Math.min(...running.map((one) => one.startedAt));
      const ended = this.#all.filter((one) => this.#lingers(one) || (one.endedAt ?? 0) > since);
      if (!running.length && !ended.length) return [];
      const frame = SPINNER[Math.floor(Date.now() / TICK) % SPINNER.length];
      const rows = [
        ...running.map((one) => {
          const rounds = one.rounds ? `↻${one.rounds} · ` : '';
          const stats = theme.fg('dim', `· ${rounds}${tokensOf(one)} token · ${elapsed(one)}`);
          const task = theme.fg('muted', line(one.task.split('\n')[0]));
          return [
            `${theme.fg('accent', frame)} ${theme.bold(line(one.name))}  ${task} ${stats}`,
            theme.fg('dim', `  ⎿  ${line(activity(one))}`),
          ];
        }),
        ...ended.map((one) => {
          const why = one.reason ? `: ${line(one.reason.split('\n')[0])}` : '';
          const how = one.state === 'answered' ? '' : ` ${one.state}${why}`;
          return [`${mark(one.state)} ${theme.fg('dim', `${line(one.name)} · ${elapsed(one)}${how}`)}`];
        }),
      ];
      const shown: string[][] = [];
      let room = TREE_LINES - 2;
      for (const row of rows) if ((room -= row.length) >= 0) shown.push(row);
      if (shown.length < rows.length) shown.push([theme.fg('dim', `+${rows.length - shown.length} more`)]);
      const colour = running.length ? 'accent' : 'dim';
      return [
        theme.fg(colour, `${running.length ? '●' : '○'} Agents`),
        ...shown.flatMap((row, i) => {
          const last = i === shown.length - 1;
          return row.map(
            (text, j) => theme.fg('dim', j ? (last ? '   ' : '│  ') : last ? '└─ ' : '├─ ') + text,
          );
        }),
      ].map((text) => truncateToWidth(text, width));
    },
    invalidate() {},
  };

  /** `main` and the subagents to open. */
  readonly list: Component & { handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined } = {
    render: (width) => {
      const listed = this.#listed;
      this.#rowAtLine = [];
      if (!listed.length) return [];
      const at = listed.findIndex((one) => one.conversation === this.#selected);
      const hint =
        this.#stopping !== undefined
          ? 'x again to stop it'
          : this.#selected !== undefined
            ? '↑↓ select · enter view · x stop · esc back'
            : this.#viewed === undefined
              ? '← or ↓ for agents'
              : 'esc back to main · ← or ↓ for agents';
      const lines = [theme.fg('dim', `  ${hint}`), ''];
      const row = (index: number, viewed: boolean, left: string, right = '') => {
        const selected = this.#selected !== undefined && index === at + 1;
        const paint = (text: string) => theme.fg(selected ? 'text' : 'dim', text);
        const cursor = selected ? theme.fg('accent', '❯ ') : '  ';
        const dot = viewed ? theme.fg('accent', '●') : theme.fg('dim', '○');
        this.#rowAtLine[lines.length] = index;
        lines.push(aligned(`${cursor}${dot} ${paint(left)}`, paint(right), width));
      };
      row(0, this.#viewed === undefined, 'main');
      const from = Math.max(0, Math.min(at + 1 - LIST_ROWS, listed.length - LIST_ROWS));
      if (from) lines.push(aligned('', theme.fg('dim', `↑ ${from} more`), width));
      listed.slice(from, from + LIST_ROWS).forEach((one, i) => {
        const name = `${line(one.name)}  ${line(one.task.split('\n')[0])}`;
        row(
          from + i + 1,
          one.conversation === this.#viewed,
          name,
          [elapsed(one), one.usage && `↓ ${tokensOf(one)} tokens`].filter(Boolean).join(' · '),
        );
      });
      const below = listed.length - from - LIST_ROWS;
      if (below > 0) lines.push(aligned('', theme.fg('dim', `↓ ${below} more`), width));
      return [...lines, ''].map((text) => truncateToWidth(text, width));
    },
    invalidate() {},
    handleMouse: ({ type, button, y }) => {
      const index = this.#rowAtLine[y];
      if (index === undefined || button !== 'left') return;
      if (type === 'click') this.#open(this.#listed[index - 1]);
      return type === 'click' || type === 'press' ? { handled: true } : undefined;
    },
  };
}
