// Read by Loom's plugin for Pi Roam (extensions/autocompact/) and by the terminal client. It lives in tui/ because the
// client is installed without the rest of the repo's packages.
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

const loom = plugin('yassimba.loom');

export const labels = loom.messages(
  {
    en: {
      read: 'See the auto-compact budget',
      use: 'Follow the auto-compact budget',
      edit: 'Change the auto-compact budget',
      title: 'Auto-compact budget',
      command: 'Set auto-compact budget…',
      search: 'autocompact context limit tokens',
      page: 'Summarise earlier context at',
      tokens: (count: number) => `${count.toLocaleString('en')} tokens`,
      standard: 'Pi’s default, when the context is almost full',
      wrong: 'Type a number of tokens from 100k to 10m, such as 400k',
      note: 'For every session. Models with a smaller context keep Pi’s default.',
    },
    de: {
      read: 'Auto-Compact-Budget sehen',
      use: 'Auto-Compact-Budget befolgen',
      edit: 'Auto-Compact-Budget ändern',
      title: 'Auto-Compact-Budget',
      command: 'Auto-Compact-Budget festlegen…',
      search: 'autocompact Kontext Limit Tokens',
      page: 'Früheren Kontext zusammenfassen ab',
      tokens: (count: number) => `${count.toLocaleString('de')} Tokens`,
      standard: 'Standard von Pi, wenn der Kontext fast voll ist',
      wrong: 'Gib eine Anzahl Tokens von 100k bis 10m ein, etwa 400k',
      note: 'Für jede Sitzung. Modelle mit kleinerem Kontext behalten den Standard von Pi.',
    },
  },
  'autocompact-labels',
);

const MIN = 100_000;
const MAX = 10_000_000;

/** How many tokens a conversation may hold before Pi summarises it, or null for Pi's default. */
export const Budget = union([int({ min: MIN, max: MAX }), nul()]);
export type Budget = Static<typeof Budget>;

/** The budget of every session in this Pi. */
export const AutocompactKind = loom.thing('autocompact', {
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

/** The budget typed as `400k`, `0.4m`, `400,000` or `400`; undefined when it is none. */
export function parseBudget(text: string): number | undefined {
  const [, digits, unit] = /^([\d.]+)([km]?)$/i.exec(text.replace(/[\s,_]|tokens$/gi, '')) ?? [];
  if (digits === undefined) return;
  const count = Number(digits);
  // Too small for tokens, so thousands were meant.
  const scale = unit ? (unit.toLowerCase() === 'm' ? 1_000_000 : 1000) : count < 10_000 ? 1000 : 1;
  const tokens = Math.round(count * scale);
  return tokens >= MIN && tokens <= MAX ? tokens : undefined;
}
