// The model picker on a phone: a sheet from the bottom, with the favorites first and every model one step further.

import { Drawer } from "@earendil-works/elanor-react";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ArrowBackIcon, CheckIcon, ChevronRightIcon, SearchIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CommandScopeProvider, useOverlayCommandScope } from "@earendil-works/pi-roam/v1/web/kit";
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import { StarIcon } from "./apps-icons.tsx";
import { messages } from "./messages.ts";
import { type Chosen, type Level, type Listed, levelName, Mark, usePicks } from "./model-parts.tsx";
import styles from "./model-sheet.module.css";
import { accountsOf, favoritesOf, found, shortName, starred } from "./models.ts";

/** As Pi's own sheets do: Android resizes the page for its keyboard, and this would then close the keyboard. */
const Keyboard = /Android/.test(navigator.userAgent) ? Fragment : Drawer.VirtualKeyboardProvider;

type SheetProps = Chosen & {
  readonly models: readonly Listed[];
  readonly onChange: (choice: ModelChoice) => void;
  readonly onClose: (said?: string) => void;
};

export function ModelSheet({ open, ...props }: SheetProps & { readonly open: boolean }) {
  return (
    <Drawer.Root onOpenChange={(next) => !next && props.onClose()} open={open}>
      <Keyboard>
        <Drawer.Portal>
          <Drawer.Backdrop />
          <Drawer.Viewport className={styles.viewport}>
            <Sheet {...props} />
          </Drawer.Viewport>
        </Drawer.Portal>
      </Keyboard>
    </Drawer.Root>
  );
}

/** Mounted while the sheet shows, so it always opens on the favorites. */
function Sheet({ models, chosen, level, onChange, onClose }: SheetProps) {
  const { t } = useMessages(messages);
  const scope = useOverlayCommandScope();
  const popup = useRef<HTMLDivElement>(null);
  const picks = usePicks({ chosen, level }, onChange);
  const [all, setAll] = useState(false);
  const pick = (model: Listed) => {
    picks.pickModel(model);
    onClose(t("pickedModel", model.info.name));
  };
  const show = (next: boolean) => {
    setAll(next);
    // The button pressed is gone, so keep the focus in the sheet.
    popup.current?.focus({ preventScroll: true });
  };
  return (
    <Drawer.Popup
      aria-label={t("chooseModel")}
      className={styles.sheet}
      data-all={all || undefined}
      data-loom-model-sheet=""
      // Focusing the search would open the keyboard over the list.
      initialFocus={popup}
      ref={(element: HTMLDivElement | null) => {
        popup.current = element;
        return scope.ref(element);
      }}
    >
      <CommandScopeProvider scope={scope}>
        <span aria-hidden="true" className={styles.handle} />
        {picks.error === undefined ? null : (
          <p className={styles.note} role="alert">
            {picks.error}
          </p>
        )}
        {all ? (
          <AllModels chosen={chosen} models={models} onBack={() => show(false)} onPick={pick} picks={picks} />
        ) : (
          <>
            <Favorites chosen={chosen} models={models} onAll={() => show(true)} onPick={pick} picks={picks} />
            {chosen === undefined || level === undefined ? null : (
              <Thinking
                level={level}
                levels={chosen.info.thinkingLevels}
                onPick={(next) => {
                  picks.pickLevel(chosen, next);
                  onClose(`${t("thinking")}: ${levelName(next)}`);
                }}
              />
            )}
          </>
        )}
      </CommandScopeProvider>
    </Drawer.Popup>
  );
}

type ListProps = {
  readonly models: readonly Listed[];
  readonly chosen: Listed | undefined;
  readonly picks: ReturnType<typeof usePicks>;
  readonly onPick: (model: Listed) => void;
};

function Favorites({ models, chosen, picks, onPick, onAll }: ListProps & { readonly onAll: () => void }) {
  const { t } = useMessages(messages);
  const favorites = favoritesOf(models, picks.memory);
  // The model in use always shows, also without a star.
  const shown = chosen === undefined || favorites.includes(chosen) ? favorites : [chosen, ...favorites];
  return (
    <div className={styles.list}>
      {shown.map((model) => (
        <Row account chosen={model.key === chosen?.key} key={model.key} model={model} onPick={onPick} />
      ))}
      {favorites.length > 0 ? null : <p className={styles.note}>{t("starInAll")}</p>}
      <button className={styles.row} data-loom-all="" onClick={onAll} type="button">
        <SearchIcon />
        <span className={styles.words}>{t("allModels")}</span>
        <ChevronRightIcon />
      </button>
    </div>
  );
}

function AllModels({ models, chosen, picks, onPick, onBack }: ListProps & { readonly onBack: () => void }) {
  const { t } = useMessages(messages);
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const accounts = useMemo(() => accountsOf(models), [models]);
  useLayoutEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "center" });
  }, []);
  const row = (model: Listed, account: boolean) => {
    const favorite = picks.memory.favorites.includes(model.key);
    return (
      <div className={styles.pair} key={model.key}>
        <Row account={account} chosen={model.key === chosen?.key} model={model} onPick={onPick} />
        <button
          aria-label={t("favorite", `${model.info.name}, ${model.account.label}`)}
          aria-pressed={favorite}
          className={styles.star}
          data-loom-star={model.key}
          onClick={() => picks.save((last) => starred(last, model.key))}
          type="button"
        >
          <StarIcon />
        </button>
      </div>
    );
  };
  const hits = query.trim() === "" ? undefined : found(models, query);
  return (
    <>
      <div className={styles.head}>
        <button className={styles.back} data-loom-back="" onClick={onBack} type="button">
          <ArrowBackIcon />
          {t("back")}
        </button>
        <Drawer.Title className={styles.title}>{t("allModels")}</Drawer.Title>
      </div>
      <label className={styles.search}>
        <SearchIcon />
        <input
          aria-label={t("searchModels")}
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          enterKeyHint="search"
          onChange={(event) => setQuery(event.currentTarget.value)}
          // The keyboard's Search button only puts the keyboard away: the list already shows what matches.
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
          placeholder={t("searchModels")}
          spellCheck={false}
          type="search"
          value={query}
        />
      </label>
      <div className={styles.list} ref={list}>
        {hits?.map((model) => row(model, true)) ??
          accounts.map((account) => (
            <section aria-label={account.label} key={account.id}>
              <h3 className={styles.account}>{account.label}</h3>
              {models.filter((model) => model.account === account).map((model) => row(model, false))}
            </section>
          ))}
        {hits?.length === 0 ? <p className={styles.note}>{t("noModelsFound")}</p> : null}
      </div>
    </>
  );
}

function Row({
  model,
  chosen,
  account,
  onPick,
}: {
  readonly model: Listed;
  readonly chosen: boolean;
  /** Whether to name the account under the model. */
  readonly account: boolean;
  readonly onPick: (model: Listed) => void;
}) {
  return (
    <button aria-current={chosen || undefined} className={styles.row} data-loom-model={model.key} onClick={() => onPick(model)} type="button">
      <Mark account={model.account} />
      <span className={styles.words}>
        {shortName(model)}
        {account ? <small>{model.account.label}</small> : null}
      </span>
      {chosen ? <CheckIcon /> : null}
    </button>
  );
}

/** Side by side, seven levels fit a phone only with short names. */
const SHORT: Partial<Record<Level, string>> = { minimal: "Min", xhigh: "X-high" };

function Thinking({ level, levels, onPick }: { readonly level: Level; readonly levels: readonly Level[]; readonly onPick: (level: Level) => void }) {
  const { t } = useMessages(messages);
  const short = (each: Level) => (each === "medium" && levels.length > 5 ? "Med" : (SHORT[each] ?? levelName(each)));
  return (
    <fieldset className={styles.thinking}>
      <legend>{t("thinking")}</legend>
      <div className={styles.levels}>
        {levels.map((each) => (
          <button aria-label={levelName(each)} aria-pressed={each === level} data-loom-level={each} key={each} onClick={() => onPick(each)} type="button">
            {short(each)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
