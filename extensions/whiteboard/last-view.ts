import { plugin } from "@earendil-works/pi-roam/v1/web";
import { whiteboard } from "./plugin.ts";

type View = { readonly scrollX: number; readonly scrollY: number; readonly zoom: number };

export const LastView = plugin(whiteboard.name).pageSlot<View | null>("view", { initial: null });
