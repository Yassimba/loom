// A bead in a message. The page and the worker share it.
import { FolderPath, obj, type Static } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { BeadId } from "./contract.ts";
import { beads } from "./plugin.ts";

export const BeadSubject = obj({ machine: MachineId, folder: FolderPath, id: BeadId });
export type BeadSubject = Static<typeof BeadSubject>;
export const BeadMention = defineMentionType(beads.id("bead"), BeadSubject);
export const labelOf = (id: string, title: string) => `${id} ${title}`.slice(0, 300);
