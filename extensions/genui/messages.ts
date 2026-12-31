import { genui } from "./plugin.ts";

export const messages = genui.messages({
  en: {
    title: "GenUI",
    drew: "Drew a card",
    drawing: "Drawing a card",
    planned: "Planned a card",
    summary: (place: "first" | "later") => (place === "first" ? "Made a card" : "made a card"),
    note: "The agent can answer with something you click, fill in or read at a glance.",
    draw: "Draw cards",
    hidden: "Off: agents here and below answer without cards.",
    failed: "This card can't be shown.",
    tooOld: "Reload this page to see the card.",
    reload: "Reload",
    partFailed: "A part of this card no longer works. Ask for a new one.",
    sending: "Sending…",
    sent: (message: string) => `Sent: ${message}`,
    cantWrite: "You can't write in this chat.",
    cantLoad: "Only people who can write in this chat see live data.",
    loading: "Loading…",
    retry: "Try again",
    larger: "Larger",
    close: "Close",
    noPicture: (name: string) => `${name} can't be shown. It may be gone.`,
    missing: (name: string, title: string) => `${name} needs the plugin ${title}. Turn it on, or ask for a new card.`,
    broken: (name: string) => `${name} can't be shown.`,
  },
});
