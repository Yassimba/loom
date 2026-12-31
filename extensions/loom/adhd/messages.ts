import { loom } from "../plugin.ts";

export const messages = loom.messages({
  en: {
    answers: "Answers",
    mode: "ADHD mode",
    on: "ADHD mode is on in this chat",
    off: "Turn on ADHD mode in this chat",
    always: "ADHD mode in new chats",
    alwaysOn: "Always use ADHD mode",
    alwaysOff: "Stop always using ADHD mode",
    alwaysWhat: "Chats you start put the next action first, number the steps and leave out tangents.",
  },
  de: {
    answers: "Antworten",
    mode: "ADHS-Modus",
    on: "Der ADHS-Modus ist in diesem Chat an",
    off: "ADHS-Modus in diesem Chat einschalten",
    always: "ADHS-Modus in neuen Chats",
    alwaysOn: "ADHS-Modus immer verwenden",
    alwaysOff: "ADHS-Modus nicht mehr immer verwenden",
    alwaysWhat: "Chats, die du beginnst, nennen zuerst den nächsten Schritt, nummerieren die Schritte und schweifen nicht ab.",
  },
});
