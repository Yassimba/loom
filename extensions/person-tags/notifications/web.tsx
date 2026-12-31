import { Button, ButtonLink, Stack } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type FacetSelf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
  ActionRow,
  ChatBubbleIcon,
  CheckIcon,
  ChoiceRow,
  ErrorLine,
  navigate,
  PickRow,
  pageHold,
  RowHeading,
  RowList,
  SwitchRow,
  useAction,
  useHeld,
  useMessages,
  useWorkspace,
  ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useOpenCommandMenu } from "@earendil-works/pi-roam/v1/web/commands";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useSyncExternalStore } from "react";
import { onFocusChange, useShownWorkspace } from "../follow.ts";
import { useStyle } from "../marks.tsx";
import { messages } from "../messages.ts";
import { personTags } from "../plugin.ts";
import { BellButton } from "./bell.tsx";
import { obstacle, subscribe } from "./browser.ts";
import { LEVELS } from "./choices.ts";
import { notificationCommands } from "./commands.tsx";
import { Looking } from "./contract.ts";
import { useChoices, usePlaces, useUntil } from "./my-choices.ts";
import { SECTION, useMyDevices, useThisDevice } from "./my-devices.ts";
import { PausePage, useSounds } from "./pages.tsx";
import { signInAt } from "./sign-in.ts";
import { OPEN_MESSAGE } from "./worker-path.ts";

export function notificationPage(self: FacetSelf) {
  pageHold(self, PageHold);
  pageHold(self, MutedMarks);
  notificationCommands(self);
  composerPart(self, { slot: "controls", part: personTags.id("bell"), component: BellButton });
  preferenceSection(self, { name: SECTION, title: messages.message("notifications"), icon: ChatBubbleIcon, component: Settings });
}

function Settings() {
  if (!useMyDevices(NOTHING)) return null;
  return (
    <Stack align="stretch" gap="large">
      <What />
      <ThisComputer />
      <ThisDevice />
      <MutedPlaces />
    </Stack>
  );
}

function What() {
  const { t } = useMessages(messages);
  const { level, setLevel, pausedUntil, setPaused } = useChoices();
  const until = useUntil();
  const action = useAction();
  const open = useOpenCommandMenu();
  return (
    <Stack align="stretch" gap="xxSmall">
      <RowHeading>{t("level")}</RowHeading>
      <RowList>
        {LEVELS.map((value) => (
          <ChoiceRow
            current={value === level}
            description={t(`${value}What`)}
            disabled={action.pending}
            end={value === level && <CheckIcon />}
            Icon={undefined}
            key={value}
            name={t(value)}
            onChoose={() => void action.run((ctx) => setLevel(value, ctx))}
          />
        ))}
        {pausedUntil ? (
          <ValueRow
            control={
              <Button disabled={action.pending} hierarchy="secondary" onClick={() => void action.run((ctx) => setPaused(0, ctx))}>
                {t("resume")}
              </Button>
            }
            description={until(pausedUntil)}
            label={t("paused")}
          />
        ) : (
          open && <ActionRow label={t("pauseCommand")} onChoose={() => open({ title: t("pause"), page: <PausePage /> })} />
        )}
      </RowList>
      <ErrorLine text={action.error} />
    </Stack>
  );
}

function MutedPlaces() {
  const { t } = useMessages(messages);
  const { mutedPlaces } = useChoices();
  if (mutedPlaces.length === 0) return null;
  return (
    <Stack align="stretch" gap="xxSmall">
      <RowHeading>{t("muted")}</RowHeading>
      <RowList>
        {mutedPlaces.map((place) => (
          <MutedPlace key={place} place={place} />
        ))}
      </RowList>
    </Stack>
  );
}

const NOTHING = [] as const;
const COMPUTER = ["computer"] as const;
const INFO = ["info"] as const;

function MutedPlace({ place }: { place: WorkspaceId }) {
  const { t } = useMessages(messages);
  const { mutedUntil, mute } = useChoices();
  const until = useUntil();
  const action = useAction();
  const hold = useWorkspace(place, INFO);
  const places = usePlaces(place).map(({ workspace }) => workspace);
  const isGone = hold.kind === "unavailable";
  const path = isGone ? [place] : places;
  if (hold.kind !== "ready" && !isGone) return null;
  const name = hold.kind === "ready" ? hold.held.data.info.name : t("gone");
  return (
    <ValueRow
      control={
        <Button
          aria-label={t("unmutePlace", name)}
          disabled={action.pending || path.length === 0}
          hierarchy="secondary"
          onClick={() => void action.run((ctx) => mute(path, 0, ctx))}
        >
          {t("unmute")}
        </Button>
      }
      description={action.error ?? until(mutedUntil([place]))}
      label={name}
    />
  );
}

function MutedMarks() {
  const { mutedPlaces, loudPlaces } = useChoices();
  const within = (place: WorkspaceId, opacity: number) =>
    ["item", "row"].map((part) => `[data-coding-${part}="${CSS.escape(place)}"] [data-coding-row-name] { opacity: ${opacity}; }`).join("");
  const own = (place: WorkspaceId) => `[data-coding-row="${CSS.escape(place)}"] [data-coding-row-name] { opacity: 0.55; }`;
  useStyle([...mutedPlaces.map((place) => within(place, 0.55)), ...loudPlaces.map((place) => within(place, 1)), ...mutedPlaces.map(own)].join(""));
  return null;
}

function ThisComputer() {
  const { t } = useMessages(messages);
  const mine = useMyDevices(COMPUTER);
  const action = useAction(mine);
  const sounds = useSounds();
  const on = mine?.data.computer ?? null;
  if (!mine || on === null) return null;
  return (
    <Stack align="stretch" gap="small">
      <RowList>
        <SwitchRow
          checked={on}
          description={t("computerWhat")}
          disabled={action.pending}
          label={t("computer")}
          onChange={(on) => void action.run((ctx) => mine.plain.setComputer({ on }, ctx))}
        />
        {on && sounds && (
          <PickRow
            label={t("sound")}
            onPick={(sound) => void action.run((ctx) => sounds.setSound({ sound }, ctx))}
            options={sounds.sounds}
            pending={action.pending}
            presentation="dropdown"
            value={sounds.picked}
          />
        )}
        {on && sounds && (
          <PickRow
            label={t("tagSound")}
            onPick={(sound) => void action.run((ctx) => sounds.setTagSound({ sound }, ctx))}
            options={sounds.tagSounds}
            pending={action.pending}
            presentation="dropdown"
            value={sounds.tag}
          />
        )}
      </RowList>
      <ErrorLine text={action.error} />
    </Stack>
  );
}

function ThisDevice() {
  const { t } = useMessages(messages);
  const { mine, isOn, setOn } = useThisDevice();
  const action = useAction(mine);
  useSyncExternalStore(onFocusChange, () => document.hasFocus());
  const why = obstacle();
  if (why)
    return (
      <Stack align="start" gap="medium">
        <p>{t(why)}</p>
        {why === "radius" && (
          <ButtonLink hierarchy="primary" href={signInAt(`/?modal=pi.chrome.me/${SECTION}`)} rel="noopener" target="_blank">
            {t("openTab")}
          </ButtonLink>
        )}
      </Stack>
    );
  if (!mine) return null;
  return (
    <>
      <RowList>
        <SwitchRow
          checked={isOn}
          description={t("what")}
          disabled={action.pending || !setOn}
          label={t("thisDevice")}
          onChange={(on) => void action.run(async (ctx) => setOn?.(on, ctx))}
        />
        <ActionRow disabled={!isOn || action.pending} label={t("test")} onChoose={() => void action.run((ctx) => mine.plain.test({}, ctx))} />
      </RowList>
      <ErrorLine text={action.error} />
    </>
  );
}

function PageHold() {
  const { mine, isOn } = useThisDevice();
  const key = mine?.data.key;
  const turnOn = mine?.plain.turnOn;
  // The browser can change its push address, so send it again on each page load.
  useEffect(() => {
    if (!isOn || !key || !turnOn || obstacle() || Notification.permission !== "granted") return;
    subscribe(key)
      .then((address) => turnOn(address, BACKGROUND_CONTEXT))
      .catch((error) => console.warn("person-tags: can't update this browser's push address", error));
  }, [isOn, key, turnOn]);

  const shown = useShownWorkspace();
  useHeld(Looking, shown && { workspace: shown }, []);

  useEffect(goWhereTapped, []);
  return null;
}

function goWhereTapped() {
  if (!("serviceWorker" in navigator)) return;
  const stop = new AbortController();
  navigator.serviceWorker.addEventListener(
    "message",
    ({ data }) => {
      if (data?.type !== OPEN_MESSAGE) return;
      const { origin, pathname, search } = new URL(data.url);
      if (origin === location.origin) navigate(pathname + search);
    },
    stop,
  );
  navigator.serviceWorker.startMessages();
  return () => stop.abort();
}
