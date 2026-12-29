import type { Conversation, ToolResult } from '../src/types.ts';

type Row = { kind: string; text: string; from?: string; result?: ToolResult };
const words = (content: unknown) =>
  typeof content === 'string'
    ? content
    : (content as { text?: string }[]).map((part) => part.text ?? '[image]').join('\n');

/** A conversation as rows of text, to compare in a test. */
export function rows({ said, live, queued, usage }: Conversation) {
  const items = said.flatMap((entry): Row[] => {
    if (entry.type === 'compaction') return [{ kind: 'compaction', text: entry.summary }];
    const { message, from } = entry;
    if (message.role === 'assistant')
      return message.content.map((part) => {
        if (part.type === 'toolCall')
          return { kind: 'call', text: `${part.name} ${JSON.stringify(part.arguments)}` };
        return part.type === 'thinking'
          ? { kind: 'thinking', text: part.thinking }
          : { kind: 'assistant', text: part.text };
      });
    const text = words((message as { content: unknown }).content);
    if (message.role === 'toolResult') return [{ kind: 'result', text, result: message as ToolResult }];
    return [{ kind: message.role, text, ...(from && { from: from.kind }) }];
  });
  return { items, busy: !!(live.run || live.compactions?.length), live, queued, usage };
}
