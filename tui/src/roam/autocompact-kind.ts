import {
  editor,
  int,
  method,
  nul,
  obj,
  plugin,
  type Static,
  union,
  viewer,
} from '@earendil-works/pi-roam/v1';

export const autocompact = plugin('yassimba.autocompact');

export const labels = autocompact.messages({
  en: {
    read: 'See the auto-compact budget',
    use: 'Follow the auto-compact budget',
    edit: 'Change the auto-compact budget',
    title: 'Auto-compact budget',
    command: 'Set auto-compact budget…',
    search: 'autocompact context limit tokens',
    page: 'Summarise older messages at',
    tokens: (count: number) => `${count.toLocaleString('en')} tokens`,
    standard: 'Pi’s default: when the chat is almost full',
    wrong: 'Type 100k to 10m, such as 400k',
    note: 'Applies to every session. Models with a smaller limit keep Pi’s default.',
  },
  de: {
    read: 'Auto-Compact-Budget sehen',
    use: 'Auto-Compact-Budget befolgen',
    edit: 'Auto-Compact-Budget ändern',
    title: 'Auto-Compact-Budget',
    command: 'Auto-Compact-Budget festlegen…',
    search: 'autocompact Kontext Limit Tokens',
    page: 'Ältere Nachrichten zusammenfassen ab',
    tokens: (count: number) => `${count.toLocaleString('de')} Tokens`,
    standard: 'Standard von Pi: wenn der Chat fast voll ist',
    wrong: 'Gib 100k bis 10m ein, etwa 400k',
    note: 'Gilt für jede Sitzung. Modelle mit kleinerem Limit behalten den Standard von Pi.',
  },
});

const MIN = 100_000;
const MAX = 10_000_000;

export const Budget = union([int({ min: MIN, max: MAX }), nul()]);
export type Budget = Static<typeof Budget>;

export const AutocompactKind = autocompact.thing('budget', {
  version: 1,
  state: { tokens: Budget },
  methods: { set: method(obj({ tokens: Budget })) },
  ticks: {
    read: { label: labels.message('read'), gives: ['tokens'], atLeast: viewer },
    use: { label: labels.message('use'), for: 'agents', gives: ['read'], atLeast: viewer },
    edit: { label: labels.message('edit'), for: 'people', gives: ['read', 'set'], atLeast: editor },
  },
  seed: { name: 'Auto-compact budget', input: {} },
});

export function parseBudget(text: string): number | undefined {
  const [, digits, unit] = /^([\d.]+)([km]?)$/i.exec(text.replace(/[\s,_]|tokens$/gi, '')) ?? [];
  if (digits === undefined) return;
  const count = Number(digits);
  const scale = unit ? (unit.toLowerCase() === 'm' ? 1_000_000 : 1000) : count < 10_000 ? 1000 : 1;
  const tokens = Math.round(count * scale);
  return tokens >= MIN && tokens <= MAX ? tokens : undefined;
}
