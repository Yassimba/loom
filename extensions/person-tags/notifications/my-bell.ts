import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { obstacle, subscribe } from "./browser.ts";
import { Bell } from "./contract.ts";
import { useChoices, usePlaces } from "./my-choices.ts";
import { openSettings, useMyDevices } from "./my-devices.ts";

const PRESSED = ["pressed"] as const;
const DEVICES = ["key", "on", "computer"] as const;

export function useBell(session: SessionId | undefined) {
  const hold = useHeld(Bell, session && { session }, PRESSED);
  const bell = hold.kind === "ready" ? hold.held : undefined;
  const action = useAction(bell);
  const mine = useMyDevices(DEVICES);
  const { level, pausedUntil, mutedUntil, mute } = useChoices();
  const path = usePlaces(session).map(({ workspace }) => workspace);
  if (!bell || !mine) return undefined;

  const { pressed } = bell.data;
  const { key, on, computer } = mine.data;
  const isSetUp = on.length > 0 || computer === true;
  const stateNow = () => {
    if (pausedUntil) return "paused";
    if (!isSetUp) return "off";
    if (pressed !== null) return pressed ? "on" : "off";
    if (mutedUntil(path)) return "muted";
    return level === "all" ? "always" : "off";
  };

  return {
    state: stateNow(),
    error: action.error,
    ask: () => {
      if (!isSetUp && obstacle()) return openSettings();
      void action.run(async (ctx) => {
        if (!isSetUp) await mine.plain.turnOn(await subscribe(key), ctx);
        await bell.plain.press({ on: true }, ctx);
      });
    },
    decline: () => void action.run((ctx) => bell.plain.press({ on: false }, ctx)),
    unmute: () => void action.run((ctx) => mute(path, 0, ctx)),
  } as const;
}
