import { type Context, type FacetSelf, idOf, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import {
  CheckIcon,
  type CommandResult,
  CompressIcon,
  command,
  ErrorLine,
  PickRow,
  pageHold,
  RowList,
  RowNote,
  type ThingSettingsProps,
  thingPage,
  useAction,
  useCommand,
  useMessages,
  useThing,
  useThings,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { loom } from "../../plugin.ts";
import { AutocompactKind, type Budget, labels, parseBudget } from "../../tui/src/roam/autocompact-kind.ts";

const PRESETS = [200_000, 300_000, 400_000, 500_000, 750_000];
const read = ["tokens"] as const;

const SetBudget = {
  id: loom.id("set-autocompact"),
  title: labels.message("command"),
  searchTerms: [labels.message("search")],
  icon: CompressIcon,
};

/** The choices offered, the budget now among them. */
function choicesWith(now: Budget): Budget[] {
  const presets = now === null || PRESETS.includes(now) ? PRESETS : [...PRESETS, now].sort((a, b) => a - b);
  return [...presets, null];
}

export const { translations } = labels;

/** Adds the auto-compact budget to the command menu and to Pi's settings. */
export function showBudget(self: FacetSelf) {
  command(self, SetBudget);
  pageHold(self, BudgetCommand);
  thingPage(self, AutocompactKind, {
    title: labels.message("title"),
    icon: CompressIcon,
    views: [],
    configuration: true,
    settings: { component: BudgetSettings, read },
  });
}

/** Holds the budget here, not in the menu's page: the menu is closed by the time a pick is saved. */
function BudgetCommand() {
  const list = useThings(PI_WORKSPACE, { kind: AutocompactKind, from: "here" });
  const row = list.kind === "ready" ? list.rows[0] : undefined;
  const thing = useThing(AutocompactKind, PI_WORKSPACE, row ? idOf(AutocompactKind, row) : undefined, read);
  const held = thing.kind === "ready" ? thing.held : undefined;
  const edit = held?.can.edit;
  const action = useAction(held);
  const save = edit && ((tokens: Budget) => action.overlap((ctx: Context) => edit.set({ tokens }, ctx)));
  useCommand(SetBudget, held && save ? () => ({ page: <BudgetPage now={held.data.tokens} save={save} /> }) : undefined);
  return null;
}

function BudgetPage({ now, save }: { now: Budget; save: (tokens: Budget) => CommandResult }) {
  const { t } = useMessages(labels);
  const query = useCommandMenuQuery().trim();
  const typed = parseBudget(query);
  const nameOf = (tokens: Budget) => (tokens === null ? t("standard") : t("tokens", tokens));
  const matching = choicesWith(now).filter((tokens) => nameOf(tokens).toLowerCase().includes(query.toLowerCase()));
  const choices = typed === undefined ? matching : [typed];
  return (
    <CommandGroup title={labels.message(choices.length ? "page" : "wrong")}>
      {choices.map((tokens) => (
        <CommandItem key={tokens} icon={tokens === now ? CheckIcon : undefined} title={nameOf(tokens)} onPick={() => save(tokens)} />
      ))}
    </CommandGroup>
  );
}

function BudgetSettings({ held, readOnly }: ThingSettingsProps<typeof AutocompactKind, typeof read>) {
  const { t } = useMessages(labels);
  const action = useAction(held);
  const { tokens: now } = held.data;
  const edit = readOnly ? undefined : held.can.edit;
  return (
    <>
      <RowList>
        <PickRow
          label={t("page")}
          presentation="dropdown"
          pending={action.pending}
          value={String(now)}
          options={choicesWith(now).map((tokens) => ({ value: String(tokens), label: tokens === null ? t("standard") : t("tokens", tokens) }))}
          onPick={edit && ((picked) => void action.run((ctx) => edit.set({ tokens: picked === "null" ? null : Number(picked) }, ctx)))}
        />
      </RowList>
      <ErrorLine text={action.error} />
      <RowNote>{t("note")}</RowNote>
    </>
  );
}
