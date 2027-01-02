import { split } from "./plugin.ts";

export const messages = split.messages({
  en: {
    chatBelow: "Split chat below",
    chatRight: "Split chat right",
    existing: "Or open a session",
    all: (count: number) => `Show all ${count}`,
    drop: "Open here",
    chat: "Chat",
    new: "New chat",
    right: "Split right",
    below: "Split down",
    zoom: "Zoom",
    leaveZoom: (behind: number) => (behind === 0 ? "Leave zoom" : `Leave zoom (${behind} behind)`),
  },
  de: {
    chatBelow: "Chat unten teilen",
    chatRight: "Chat rechts teilen",
    existing: "Oder eine Sitzung öffnen",
    all: (count: number) => `Alle ${count} anzeigen`,
    drop: "Hier öffnen",
    chat: "Chat",
    new: "Neuer Chat",
    right: "Rechts teilen",
    below: "Unten teilen",
    zoom: "Vergrößern",
    leaveZoom: (behind: number) => (behind === 0 ? "Verkleinern" : `Verkleinern (${behind} dahinter)`),
  },
});
