// The model picker under the message field: a panel with favorites, accounts, models and thinking levels, or on a phone a sheet
// (`model-sheet.tsx`). Pi's own picker still draws the other places, such as settings, and the states with nothing to pick.

import { announce, SearchableDropdown, Tooltip } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { CompatibleKind, type ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { CheckIcon, Popover, useMessages, useNarrowViewport, usePopup, useSheet, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import type { ModelPickerProps } from "@earendil-works/pi-roam/v1/web/providers";
import { type ComponentType, type KeyboardEvent, type ReactNode, type RefObject, useImperativeHandle, useMemo, useRef, useState } from "react";
import { StarIcon } from "./apps-icons.tsx";
import { messages } from "./messages.ts";
import { type Chosen, type Level, LevelBars, type Listed, levelName, Mark, usePicks } from "./model-parts.tsx";
import styles from "./model-picker.module.css";
import { ModelSheet } from "./model-sheet.tsx";
import { accountsOf, favoritesOf, found, hasLevels, keyOf, modelsOf, runsAt, shortName, starred } from "./models.ts";

type PickerProps = ModelPickerProps & { readonly models: readonly ProviderRows[]; readonly onChange: (choice: ModelChoice) => void };

const FAVORITES = "favorites";
const SHEET = "models";

export const withModels = (BuiltIn: ComponentType<ModelPickerProps>) =>
  function ModelPicker(props: ModelPickerProps) {
    const { models, onChange, onNone, variant } = props;
    const ours = variant === "ghost" && onNone === undefined && models?.some((row) => row.models.length > 0);
    if (!ours || models === undefined || onChange === undefined) return <BuiltIn {...props} />;
    return <Picker {...props} models={models} onChange={onChange} />;
  };

function Picker({ models: rows, value, onChange, returnFocus, addProvidersAt, ref }: PickerProps) {
  const { t } = useMessages(messages);
  const popup = usePopup();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  // `at`: a guest may only know a provider through this session. Pi gives the session here for its "Add a model provider".
  const { things, loading } = useTargetNames({ things: rows.map((row) => row.provider), at: addProvidersAt });
  const models = useMemo(
    () => modelsOf(rows, (provider) => things.get(provider as ThingId)?.kind ?? (loading ? undefined : CompatibleKind.name)),
    [rows, things, loading],
  );
  const chosen = value === null ? undefined : models.find((model) => model.key === keyOf(value));
  const narrow = useNarrowViewport();
  const sheet = usePhoneSheet();
  const sheetOpen = sheet.isOpen;
  // A sheet stays one when the window gets wider under it.
  const phone = narrow || sheetOpen;
  useImperativeHandle(ref, () => ({ open: () => (phone ? sheet.open() : popup.onOpenChange(true)) }), [phone, sheet, popup]);
  const level = value !== null && chosen !== undefined && hasLevels(chosen) ? (runsAt(value.thinking, chosen.info.thinkingLevels) as Level) : undefined;
  const name = chosen?.info.name ?? value?.model ?? t("chooseModel");
  const trigger = {
    "aria-label": [t("model"), name, chosen?.account.label, level && levelName(level)].filter(Boolean).join(", "),
    className: styles.trigger,
    "data-loom-models": "",
    "data-providers-model-trigger": "",
    "data-providers-picker": "pick",
    ref: button,
    children: (
      <>
        {chosen === undefined ? null : <Mark account={chosen.account} />}
        <span className={styles.name}>{chosen === undefined ? name : shortName(chosen)}</span>
        {chosen === undefined || level === undefined ? null : <LevelBars level={level} levels={chosen.info.thinkingLevels} />}
      </>
    ),
  };
  const close = (said?: string) => {
    if (said !== undefined && button.current !== null) announce(said, button.current);
    // The sheet gives the focus back itself: into the message field only from there, or the keyboard would come up.
    if (phone) return sheet.close();
    popup.onOpenChange(false);
    // At once: the panel gives the focus back only after it has faded, and keys typed until then would be lost.
    if (returnFocus !== undefined) queueMicrotask(returnFocus);
  };
  if (phone)
    return (
      <>
        <button {...trigger} aria-expanded={sheetOpen} aria-haspopup="dialog" onClick={sheet.open} type="button" />
        <ModelSheet chosen={chosen} level={level} models={models} onChange={onChange} onClose={close} open={sheetOpen} />
      </>
    );
  return (
    <Popover.Root
      popup={{
        ...popup,
        onOpenChange: (open, details) => {
          popup.onOpenChange(open, details);
          const reason = details !== undefined && "reason" in details ? details.reason : undefined;
          if (!open && returnFocus !== undefined && (reason === "escape-key" || reason === "trigger-press")) queueMicrotask(returnFocus);
        },
      }}
    >
      <Popover.Trigger {...trigger} title={chosen && [chosen.info.name, chosen.account.label, level && levelName(level)].filter(Boolean).join(", ")} />
      <Popover.Portal>
        <Popover.Positioner align="start" collisionPadding={8} side="top" sideOffset={4}>
          <Popover.Popup
            aria-label={t("chooseModel")}
            className={styles.panel}
            data-loom-model-panel=""
            finalFocus={() => {
              if (returnFocus === undefined) return true;
              const focused = document.activeElement;
              if (focused === null || focused === document.body || panel.current?.contains(focused)) returnFocus();
              return false;
            }}
            // On a touch screen, focusing the search would open the keyboard over the list.
            initialFocus={() => (matchMedia("(pointer: coarse)").matches ? panel.current : search.current)}
            ref={panel}
          >
            <Panel chosen={chosen} level={level} models={models} onChange={onChange} onClose={close} search={search} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** A sheet that the phone's Back closes. Safari sometimes loses the page's history, and then Pi's own sheets fail: open without. */
function usePhoneSheet() {
  const { open, close, isOpen } = useSheet();
  const [alone, setAlone] = useState(false);
  return {
    isOpen: alone || isOpen(SHEET),
    open: () => {
      const { navigation } = window;
      if (navigation.currentEntry !== null) open(SHEET);
      // Pi's sheet also fails, without a word, when the entry goes missing while it opens.
      if (navigation.currentEntry === null) setAlone(true);
    },
    close: () => {
      setAlone(false);
      close();
    },
  };
}

function Panel({
  models,
  chosen,
  level,
  search,
  onChange,
  onClose,
}: Chosen & {
  readonly models: readonly Listed[];
  readonly search: RefObject<HTMLInputElement | null>;
  readonly onChange: (choice: ModelChoice) => void;
  readonly onClose: (said: string) => void;
}) {
  const { t } = useMessages(messages);
  const { memory, save, error, pickModel, pickLevel } = usePicks({ chosen, level }, onChange);
  const levels = useRef<HTMLDivElement>(null);
  const accounts = useMemo(() => accountsOf(models), [models]);
  const favorites = useMemo(() => favoritesOf(models, memory), [models, memory]);
  const [picked, setPicked] = useState<string>();
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState<string>();
  // Until the person picks a tab: their favorites, or without any, the account in use.
  const tab = picked ?? (favorites.length > 0 ? FAVORITES : (chosen?.account.id ?? accounts[0]?.id ?? FAVORITES));
  const searching = query.trim() !== "";
  const shown = searching ? found(models, query) : tab === FAVORITES ? favorites : models.filter((model) => model.account.id === tab);

  const pick = (model: Listed) => {
    pickModel(model);
    // Stays open for a level, unless there is none to pick.
    if (model.key === chosen?.key || !hasLevels(model)) onClose(t("pickedModel", model.info.name));
  };
  const setLevel = (model: Listed, next: Level) => {
    pickLevel(model, next);
    onClose(`${t("thinking")}: ${levelName(next)}`);
  };
  const intoLevels = (event: KeyboardEvent<HTMLInputElement>) => {
    const { selectionStart, value } = event.currentTarget;
    const button = levels.current?.querySelector<HTMLElement>("[aria-pressed=true]") ?? levels.current?.querySelector("button");
    if (event.key !== "ArrowRight" || selectionStart !== value.length || !button) return;
    event.preventDefault();
    button.focus();
  };
  const alongLevels = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = [...event.currentTarget.querySelectorAll("button")];
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.key === "ArrowLeft") search.current?.focus();
    else if (step !== undefined) buttons[buttons.indexOf(event.target as HTMLButtonElement) + step]?.focus();
    else return;
    event.preventDefault();
  };

  return (
    <SearchableDropdown.Root
      autoHighlight
      filteredItems={shown}
      inline
      inputValue={query}
      isItemEqualToValue={(item: Listed, value: Listed) => item.key === value.key}
      items={models}
      itemToStringLabel={(item: Listed) => item.info.name}
      onInputValueChange={(next, details) => {
        // A pick also changes the text, but the search should stay as typed.
        if (details.reason === "input-change") setQuery(next);
      }}
      onItemHighlighted={(item: Listed | undefined) => item !== undefined && setHighlighted(item.key)}
      onValueChange={(next: Listed | null) => next !== null && pick(next)}
      open
      value={chosen ?? null}
    >
      <div className={styles.accounts}>
        <Tab chosen={!searching && tab === FAVORITES} id={FAVORITES} label={t("favorites")} onPick={setPicked} onQuery={setQuery}>
          <StarIcon />
        </Tab>
        {accounts.map((account) => (
          <Tab chosen={!searching && tab === account.id} id={account.id} key={account.id} label={account.label} onPick={setPicked} onQuery={setQuery}>
            <Mark account={account} />
            {account.badge === undefined ? null : <b className={styles.badge}>{account.badge}</b>}
          </Tab>
        ))}
      </div>
      <div className={styles.models}>
        <SearchableDropdown.InputGroup className={styles.search}>
          <SearchableDropdown.Input aria-label={t("searchModels")} onKeyDown={intoLevels} placeholder={t("searchModels")} ref={search} />
        </SearchableDropdown.InputGroup>
        {error === undefined ? null : (
          <p className={styles.note} role="alert">
            {error}
          </p>
        )}
        <SearchableDropdown.Empty className={styles.empty}>{t(searching ? "noModelsFound" : "noFavorites")}</SearchableDropdown.Empty>
        <SearchableDropdown.List aria-label={t("model")} className={styles.list} key={searching ? "search" : tab}>
          {shown.map((model) => {
            const favorite = memory.favorites.includes(model.key);
            return (
              <div className={styles.row} key={model.key} role="presentation">
                <SearchableDropdown.Item className={styles.item} data-loom-model={model.key} value={model}>
                  <Mark account={model.account} />
                  <span className={styles.name}>{model.info.name}</span>
                  {model.key === chosen?.key ? <CheckIcon /> : null}
                  {searching || tab === FAVORITES ? <span className={styles.account}>{model.account.label}</span> : null}
                </SearchableDropdown.Item>
                <button
                  aria-label={t("favorite", `${model.info.name}, ${model.account.label}`)}
                  aria-pressed={favorite}
                  className={styles.star}
                  data-loom-star={model.key}
                  onClick={() => save((last) => starred(last, model.key))}
                  // Only the highlighted row's star is a tab stop, so Tab does not pass every model.
                  tabIndex={model.key === highlighted ? 0 : -1}
                  type="button"
                >
                  <StarIcon />
                </button>
              </div>
            );
          })}
        </SearchableDropdown.List>
      </div>
      <div className={styles.levels}>
        <h3 className={styles.heading}>{t("thinking")}</h3>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset can't scroll in every browser. */}
        <div aria-label={t("thinking")} className={styles.list} onKeyDown={alongLevels} ref={levels} role="group">
          {chosen === undefined || level === undefined ? (
            <p className={styles.note}>{t("noThinking")}</p>
          ) : (
            chosen.info.thinkingLevels.map((each) => (
              <button
                aria-pressed={each === level}
                className={styles.item}
                data-loom-level={each}
                key={each}
                onClick={() => setLevel(chosen, each)}
                tabIndex={each === level ? 0 : -1}
                type="button"
              >
                {levelName(each)}
                {each === level ? <CheckIcon /> : null}
              </button>
            ))
          )}
        </div>
      </div>
    </SearchableDropdown.Root>
  );
}

function Tab({
  id,
  label,
  chosen,
  onPick,
  onQuery,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly chosen: boolean;
  readonly onPick: (id: string) => void;
  readonly onQuery: (query: string) => void;
  readonly children: ReactNode;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        aria-label={label}
        aria-pressed={chosen}
        className={styles.tab}
        data-loom-models-tab={id}
        onClick={() => {
          onQuery("");
          onPick(id);
        }}
      >
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="left">
          <Tooltip.Popup>{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
