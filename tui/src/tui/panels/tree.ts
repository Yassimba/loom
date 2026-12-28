import { type SettingsManager, TreeSelectorComponent } from '../pi.ts';
import type { Outline } from '../../types.ts';
import type { Panel } from './panel.ts';

const labelsThisRun = new Map<string, { label: string; at: string }>();

/**
 * Pi's `/tree` over a Roam conversation, which is one line of entries: each the child of the one before. Answers the
 * entry chosen.
 */
export function browse(
  outline: Outline[],
  session: string,
  show: Panel,
  rows: number,
  filter?: ReturnType<SettingsManager['getTreeFilterMode']>,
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
    const mark = labelsThisRun.get(key(outline[i].id));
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
        // Pi's browser wants whole session entries and reads only the members an outline has.
        children as never,
        outline.at(-1)?.id ?? null,
        rows,
        (id) => finish(outline.find((entry) => entry.id === id)),
        () => finish(),
        (id, label) => {
          if (label) labelsThisRun.set(key(id), { label, at: new Date().toISOString() });
          else labelsThisRun.delete(key(id));
        },
        undefined,
        filter,
      ),
  );
}
