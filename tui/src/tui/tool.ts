import {
  createBashToolDefinition,
  createEditToolDefinition,
  createFindToolDefinition,
  createGrepToolDefinition,
  createLsToolDefinition,
  createPowerShellToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
  type SettingsManager,
  type ToolDefinition,
  type ToolRenderers,
  ToolExecutionComponent,
} from './pi.ts';
import type { Component, TUI } from '@earendil-works/pi-tui';
import type { Item, ToolCall } from '../types.ts';
import { clean, line } from './text.ts';

const renderers = new Map<string, (cwd: string) => ToolDefinition<any, any, any>>([
  ['bash', createBashToolDefinition],
  ['powershell', createPowerShellToolDefinition],
  ['read', createReadToolDefinition],
  ['edit', createEditToolDefinition],
  ['write', createWriteToolDefinition],
  ['grep', createGrepToolDefinition],
  ['find', createFindToolDefinition],
  ['ls', createLsToolDefinition],
]);

/** Lets an extension choose how a tool is drawn. `base` answers how it would be without. */
export type DrawTool = (name: string, base: () => ToolRenderers | undefined) => ToolRenderers | undefined;

/** Stock Pi's box for one tool call. */
export function toolBox(
  item: Item,
  tool: ToolCall,
  expanded: boolean,
  tui: TUI,
  cwd: string,
  settings: SettingsManager,
  draw: DrawTool,
) {
  const name = item.title ?? '';
  // An empty definition gives other tools the generic preview; none at all would print their full output.
  const definition = draw(name, () => renderers.get(name)?.(cwd)) ?? {};
  const box = new ToolExecutionComponent(
    line(name),
    tool.id,
    clean(tool.args),
    {
      showImages: settings.getShowImages(),
      imageWidthCells: settings.getImageWidthCells(),
      outputPad: settings.getOutputPad(),
    },
    definition,
    tui,
    cwd,
  );
  box.setExpanded(expanded);
  updateToolBox(box, tool);
  return box;
}

/** Roam ends a result with its notices in `<harness>` tags for the model. People need only the text. */
function withoutTags(content: NonNullable<ToolCall['result']>['content']) {
  const last = content.at(-1);
  const notices = last?.type === 'text' && last.text.match(/^<harness>\n([\s\S]*)\n<\/harness>$/)?.[1];
  if (!notices) return content;
  return [...content.slice(0, -1), { type: 'text' as const, text: notices.replace(/^\[error\] /gm, '') }];
}

/** Ends the box's running timer. It would otherwise redraw a removed box and keep the process alive. */
export function stopToolBox(box: Component) {
  if (box instanceof ToolExecutionComponent) box.updateResult({ content: [], isError: false });
}

export function updateToolBox(box: ToolExecutionComponent, { args, result, live }: ToolCall) {
  box.updateArgs(clean(args));
  if (result) {
    const { content, details, isError, durationMs } = result;
    box.updateResult({ ...clean({ content: withoutTags(content), details }), isError, durationMs });
  } else if (live) {
    if (live.status === 'running') box.markExecutionStarted();
    const parked = live.status === 'sleeping' || live.status === 'waiting';
    const text = live.output || (parked ? live.status : '');
    box.updateResult(
      clean({ content: [{ type: 'text', text }], details: live.details, isError: false }),
      true,
    );
  }
}
