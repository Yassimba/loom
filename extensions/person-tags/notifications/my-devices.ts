import type { Context } from "@earendil-works/pi-roam/v1";
import { type Read, useHeld } from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { pageSignIn } from "@earendil-works/pi-roam/v1/web/sign-in";
import { useState } from "react";
import { subscribe, unsubscribe } from "./browser.ts";
import { MyDevices } from "./contract.ts";

export const SECTION = "inbox-notifications";
export const openSettings = () => openModalRoute(MeModalRoute, [SECTION]);

export function useMyDevices<const R extends Read<typeof MyDevices>>(read: R) {
  const hold = useHeld(MyDevices, {}, read);
  return hold.kind === "ready" ? hold.held : undefined;
}

const THIS = ["key", "on"] as const;

export function useThisDevice() {
  const mine = useMyDevices(THIS);
  const [signIn] = useState(pageSignIn);
  const isOn = !!signIn && !!mine?.data.on.includes(signIn);
  const setOn =
    mine?.data.key &&
    (async (on: boolean, ctx: Context) => {
      if (on) return void (await mine.plain.turnOn(await subscribe(mine.data.key), ctx));
      await mine.plain.turnOff({}, ctx);
      await unsubscribe();
    });
  return { mine, isOn, setOn: setOn || undefined };
}
