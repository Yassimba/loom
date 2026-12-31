import { agentTool, method, obj, Session, SessionId, str, unknown } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { genui } from "./plugin.ts";

export type Owner = { readonly plugin: string; readonly title: string };
/** A kept copy: its path on the machine, and its size in pixels. */
export type Picture = { readonly path: string; readonly width: number; readonly height: number };
/** By the path that the card has. */
export type Pictures = { readonly machine: MachineId; readonly files: Readonly<Record<string, Picture>> };
export type CardData = { readonly card: string; readonly from: Readonly<Record<string, Owner>>; readonly pictures?: Pictures };
export const CardShown = genui.entry<CardData>("card");

export const GuideRead = genui.entry<{ parts: string[] }>("guide");

export const SWITCHES = ["draw"] as const;
export const CardsKind = genui.thing("cards", toolSwitches(SWITCHES, "GenUI"));
export const DRAW_TOOL = agentTool(CardsKind.name, "draw");

export const ViewData = genui.remote("view-data", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  state: {},
  methods: { load: method(obj({ plugin: str(), component: str(), parameters: unknown() }), unknown()) },
  ticks: { send: { gives: ["load"] } },
});
