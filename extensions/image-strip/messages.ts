import { imageStrip } from "./plugin.ts";

export const messages = imageStrip.messages({
  en: {
    images: "Images the agents looked at",
    all: "All images of this work",
    image: "Image",
    readBy: (image: string, agent: string) => `${image}, ${agent}`,
    place: (number: number, count: number) => `${number} of ${count}`,
    more: (count: number) => `Show ${count} more`,
    failed: (image: string) => `Can't load ${image}. Select to try again.`,
    download: "Download",
    close: "Close",
    previous: "Previous image",
    next: "Next image",
  },
  de: {
    images: "Bilder, die die Agenten angesehen haben",
    all: "Alle Bilder dieser Arbeit",
    image: "Bild",
    readBy: (image: string, agent: string) => `${image}, ${agent}`,
    place: (number: number, count: number) => `${number} von ${count}`,
    more: (count: number) => `${count} weitere zeigen`,
    failed: (image: string) => `${image} lässt sich nicht laden. Zum Wiederholen auswählen.`,
    download: "Herunterladen",
    close: "Schließen",
    previous: "Vorheriges Bild",
    next: "Nächstes Bild",
  },
});
