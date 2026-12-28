import {
  bool,
  int,
  KindName,
  listOf,
  obj,
  oneOf,
  PLACED_PATH_PATTERN,
  plugin,
  Server,
  str,
  ThingsList,
  until,
  WorkspaceId,
} from '@earendil-works/pi-roam/v1';
import { MachineId } from '@earendil-works/pi-roam/v1/environments';
import { defineMentionType, mentionPart } from '@earendil-works/pi-roam/v1/mentions';
import { SkillsKind } from '../../node_modules/@earendil-works/pi-roam/dist/plugins/prompt/contract.js';
import type { Client, Detail, Draft } from '../types.ts';
import { placeOf, read } from './sessions.ts';

// Roam 1.10's composer catalog; its worker expands mentions, never the client.
const source = oneOf('user', 'project');
const file = { position: int(), path: str(), source };
const catalog = plugin('pi.prompt').remote('skills-list', {
  version: 1,
  params: {
    workspace: WorkspaceId,
    machine: MachineId,
    folder: str({ max: 4096, pattern: `^$|${PLACED_PATH_PATTERN}` }),
  },
  hostAddress: () => Server(),
  admission: obj({ kind: KindName, within: oneOf('machine', 'place') }),
  state: {
    status: oneOf('reading', 'failed', 'found'),
    skills: listOf(obj({ ...file, name: str(), description: str(), disableModelInvocation: bool() })),
    skipped: listOf(obj(file)),
  },
});
export type Skill = { name: string; description: string };
export async function listSkills(c: Client, d: Detail | Draft): Promise<Skill[]> {
  const workspace = placeOf(d);
  if (!d.location) return [];
  const thing = await read(
    c,
    ThingsList,
    { workspace, kind: SkillsKind.name, from: '' },
    async (ref) =>
      (await until(ref.list, () => true, c.ctx)).rows.findLast((r) => r.letIn && !r.hidden)?.thing,
  );
  if (!thing) return [];
  const switches = await read(c, SkillsKind.contract, { workspace, thing }, async (ref) =>
    !ref.user || !ref.project
      ? { user: false, project: false }
      : {
          user: await until(ref.user, () => true, c.ctx),
          project: await until(ref.project, () => true, c.ctx),
        },
  );
  return read(c, catalog, { workspace, ...d.location }, async (ref) => {
    if ((await until(ref.status, (s) => s !== 'reading', c.ctx)) === 'failed')
      throw Error('Could not read skills');
    const { rows } = await until(ref.skills, () => true, c.ctx);
    const byName = new Map<string, Skill>();
    for (const row of rows)
      if (switches[row.source] && !byName.has(row.name) && /^[\w.-]{1,200}$/.test(row.name))
        byName.set(row.name, { name: row.name, description: row.description });
    return [...byName.values()];
  });
}
const skill = defineMentionType('pi.prompt.skill', obj({ name: str({ min: 1, max: 200 }) }));
export function parts(text: string, skills: readonly Skill[]) {
  const known = new Set(skills.map((s) => s.name));
  if (text.startsWith('/skill:')) {
    const name = text.slice(7).split(/\s/)[0];
    if (!known.has(name)) throw Error(`Unknown skill: ${name}`);
    text = '@' + text.slice(7);
  }
  const result: (string | ReturnType<typeof mentionPart>)[] = [];
  let start = 0;
  for (const match of text.matchAll(/(?<!\S)@([\w.-]+)(?=\s|$|[,!?;:])/g)) {
    const name = match[1];
    if (!known.has(name)) continue;
    if (match.index > start) result.push(text.slice(start, match.index));
    result.push(mentionPart(skill, { name }, name));
    start = match.index + match[0].length;
  }
  if (start < text.length) result.push(text.slice(start));
  return result;
}
