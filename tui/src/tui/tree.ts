import { TreeSelectorComponent } from '@earendil-works/pi-coding-agent';
import type { Outline } from '../types.ts';
import type { Panel } from './dialog.ts';
import './keys.ts'; // the browser matches and prints the keys set here
import './tool.ts'; // sets Pi's theme

// Labels live for this run of Loom: Roam has nowhere to keep them. Keyed by session and entry.
const labels = new Map<string, { label: string; at: string }>();

/**
 * Pi's `/tree` over a Roam conversation, which is one line of entries: each the child of the one before. Answers the
 * entry chosen.
 */
export function browse(
  outline: Outline[],
  session: string,
  show: Panel,
  rows: number,
): Promise<Outline | undefined> {
  const key = (id: string) => `${session}\n${id}`;
  type Node = {
    entry: Outline & { parentId: string | null };
    children: Node[];
    label?: string;
    labelTimestamp?: string;
  };
  let children: Node[] = [];
  for (let i = outline.length - 1; i >= 0; i--) {
    const mark = labels.get(key(outline[i].id));
    children = [
      {
        entry: { ...outline[i], parentId: outline[i - 1]?.id ?? null },
        children,
        ...(mark && { label: mark.label, labelTimestamp: mark.at }),
      },
    ];
  }
  return show<Outline>(
    (_, finish) =>
      new TreeSelectorComponent(
        children as never, // Pi's browser reads only these members of a session entry
        outline.at(-1)?.id ?? null,
        rows,
        (id) => finish(outline.find((entry) => entry.id === id)),
        () => finish(),
        (id, label) => {
          if (label) labels.set(key(id), { label, at: new Date().toISOString() });
          else labels.delete(key(id));
        },
      ),
  );
}
