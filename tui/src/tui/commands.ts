import { Container } from '@earendil-works/pi-tui';
import {
  type BashExecutionComponent,
  bashExecutionToText,
  type BashResult,
  type TruncationResult,
} from './pi.ts';

/** Reads `!command`, or `!!command`, whose output is hidden from the agent. */
export function parseCommand(text: string) {
  const [, bangs, command] = text.match(/^(!!?)\s*(\S.*)$/s) ?? [];
  return command ? { command, hidden: bangs === '!!' } : undefined;
}

/** A path as one word of a shell command. */
export const shellQuoted = (path: string) =>
  /^[\w./-]+$/.test(path) ? path : `'${path.replaceAll("'", `'\\''`)}'`;

/** The commands run in one session since its last message, as Pi's own blocks. */
export class Commands extends Container {
  /** The blocks whose command has ended, with the output for the agent: empty for `!!`. */
  readonly #ended = new Map<BashExecutionComponent, string>();

  /** Shows `block` and completes it with `execution`. */
  async add(block: BashExecutionComponent, hidden: boolean, execution: Promise<BashResult>) {
    this.addChild(block);
    let output = '';
    try {
      const result = await execution;
      block.setComplete(
        result.exitCode,
        result.cancelled,
        // The block reads only these two members.
        result.truncated ? ({ truncated: true, content: result.output } as TruncationResult) : undefined,
        result.fullOutputPath,
        result.fullOutputError,
      );
      if (!hidden)
        output = bashExecutionToText({
          role: 'bashExecution',
          command: block.getCommand(),
          timestamp: Date.now(),
          ...result,
        });
    } catch (error) {
      block.setComplete(undefined, false);
      throw error;
    } finally {
      this.#ended.set(block, output);
    }
  }

  setExpanded(expanded: boolean) {
    for (const block of this.children as BashExecutionComponent[]) block.setExpanded(expanded);
  }

  /** The output for the agent so far. `clear` takes those commands off the screen, once a message carried it. */
  output() {
    const ended = [...this.#ended];
    return {
      text: ended
        .map(([, output]) => output)
        .filter(Boolean)
        .join('\n\n'),
      clear: () => {
        for (const [block] of ended) {
          this.#ended.delete(block);
          this.removeChild(block);
        }
      },
    };
  }
}
