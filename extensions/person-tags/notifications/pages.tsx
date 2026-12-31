import type { Context, MessageData, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { CheckIcon, type CommandResult, SettingsIcon, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import type { ComponentType } from "react";
import { messages } from "../messages.ts";
import { obstacle } from "./browser.ts";
import { FOREVER, inAnHour, LEVELS, tomorrowMorning } from "./choices.ts";
import { BellIcon, BellOffIcon, BellOnIcon } from "./icons.tsx";
import { useChoices, useUntil } from "./my-choices.ts";
import { openSettings, useMyDevices, useThisDevice } from "./my-devices.ts";
import { NO_SOUND } from "./sounds.ts";

export type Mutable = { name: string; path: readonly WorkspaceId[] };

type Item = { title: string; hint?: string | undefined; icon?: ComponentType | undefined; onPick: () => CommandResult };

function Items({ title, items }: { title: MessageData; items: readonly Item[] }) {
  const query = useCommandMenuQuery();
  const found = items.filter((item) => rankLabel(query, item.title) > 0);
  if (found.length === 0) return null;
  return (
    <CommandGroup title={title}>
      {found.map((item) => (
        <CommandItem key={item.title} {...item} />
      ))}
    </CommandGroup>
  );
}

function Quiet({ title, end, stop, set }: { title: MessageData; end: number; stop: string; set: (end: number, ctx: Context) => Promise<void> }) {
  const { t } = useMessages(messages);
  const until = useUntil();
  const action = useAction();
  const pick = (end: number) => () => action.run((ctx) => set(end, ctx));
  const [hour, tomorrow] = [inAnHour(Date.now()), tomorrowMorning(Date.now())];
  const items = end
    ? [{ title: stop, hint: until(end), icon: BellIcon, onPick: pick(0) }]
    : [
        { title: t("forAnHour"), hint: until(hour), icon: BellOffIcon, onPick: pick(hour) },
        { title: t("untilTomorrow"), hint: until(tomorrow), icon: BellOffIcon, onPick: pick(tomorrow) },
        { title: t("untilITurnItOn"), icon: BellOffIcon, onPick: pick(FOREVER) },
      ];
  return <Items items={items} title={title} />;
}

export function MutePage({ mutable }: { mutable: readonly Mutable[] }) {
  const { t } = useMessages(messages);
  const { mutedUntil, mute } = useChoices();
  return mutable.map(({ name, path }) => {
    const end = mutedUntil(path);
    const title = messages.message(end ? "mutedPlace" : "mutePlace", name);
    return <Quiet end={end} key={path[0]} set={(end, ctx) => mute(path, end, ctx)} stop={t("unmute")} title={title} />;
  });
}

export function PausePage() {
  const { t } = useMessages(messages);
  const { pausedUntil, setPaused } = useChoices();
  return <Quiet end={pausedUntil} set={setPaused} stop={t("resume")} title={messages.message(pausedUntil ? "paused" : "pause")} />;
}

const SOUND = ["sound"] as const;

export function useSounds() {
  const { t } = useMessages(messages);
  const mine = useMyDevices(SOUND);
  if (!mine?.data.sound) return undefined;
  const { all, picked, tag } = mine.data.sound;
  const { setSound, setTagSound } = mine.plain;
  const sounds = all.map((value) => ({ value, label: value === NO_SOUND ? t("noSound") : value }));
  return { mine, picked, tag, sounds, tagSounds: [{ value: "", label: t("sameSound") }, ...sounds], setSound, setTagSound };
}

export function SoundPage() {
  const mine = useSounds();
  const action = useAction(mine?.mine);
  if (!mine) return null;
  const itemsOf = (sounds: typeof mine.sounds, picked: string, set: typeof mine.setSound) =>
    sounds.map(({ value, label }) => ({
      title: label,
      icon: value === picked ? CheckIcon : undefined,
      onPick: () => action.run((ctx) => set({ sound: value }, ctx)),
    }));
  return (
    <>
      <Items items={itemsOf(mine.sounds, mine.picked, mine.setSound)} title={messages.message("sound")} />
      <Items items={itemsOf(mine.tagSounds, mine.tag, mine.setTagSound)} title={messages.message("tagSound")} />
    </>
  );
}

export function AllPage({ mutable }: { mutable: readonly Mutable[] }) {
  const { t } = useMessages(messages);
  const { level, setLevel, pausedUntil } = useChoices();
  const until = useUntil();
  const hasSounds = useSounds() !== undefined;
  const { mine, isOn, setOn } = useThisDevice();
  const action = useAction(mine);
  const levels = LEVELS.map((value) => ({
    title: t(value),
    hint: t(`${value}What`),
    icon: value === level ? CheckIcon : undefined,
    onPick: () => action.run((ctx) => setLevel(value, ctx)),
  }));
  const more: Item[] = [
    ...(mutable.length > 0 ? [{ title: t("muteCommand"), icon: BellOffIcon, onPick: () => ({ page: <MutePage mutable={mutable} /> }) }] : []),
    {
      title: t(pausedUntil ? "paused" : "pauseCommand"),
      hint: pausedUntil ? until(pausedUntil) : undefined,
      icon: BellOffIcon,
      onPick: () => ({ page: <PausePage /> }),
    },
    ...(hasSounds ? [{ title: t("soundCommand"), icon: BellIcon, onPick: () => ({ page: <SoundPage /> }) }] : []),
    {
      title: t("thisDevice"),
      icon: isOn ? CheckIcon : BellOnIcon,
      onPick: () => (setOn && !obstacle() ? action.run((ctx) => setOn(!isOn, ctx)) : openSettings()),
    },
    { title: t("settingsCommand"), icon: SettingsIcon, onPick: openSettings },
  ];
  return (
    <>
      <Items items={levels} title={messages.message("level")} />
      <Items items={more} title={messages.message("notifications")} />
    </>
  );
}
