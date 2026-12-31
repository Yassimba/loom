import type { ImageViewerItem } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { messages } from "./messages.ts";
import type { AgentImage } from "./use-images.ts";

/**
 * An image as the viewer takes it. The viewer keeps the object it opened with, and finds the small image by it. So
 * there is one object for each image, and loading changes that object.
 */
export type Picture = { -readonly [Key in keyof ImageViewerItem]: ImageViewerItem[Key] } & {
  readonly image: AgentImage;
  readonly label: string;
  readonly filename: string;
  state: "new" | "loading" | "ready" | "failed";
};
export type Pictures = ReturnType<typeof usePictures>;

export function usePictures(read: (image: AgentImage) => Promise<Uint8Array | undefined>) {
  const { t } = useMessages(messages);
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const pictures = useRef(new WeakMap<AgentImage, Picture>());
  const urls = useRef<string[]>([]);
  useEffect(
    () => () => {
      for (const url of urls.current) URL.revokeObjectURL(url);
      urls.current = [];
      pictures.current = new WeakMap();
    },
    [],
  );

  const of = (image: AgentImage): Picture => {
    const before = pictures.current.get(image);
    if (before) return before;
    const name = image.name ?? t("image");
    const label = image.agent === undefined ? name : t("readBy", name, image.agent);
    const filename = image.name ?? `image.${image.mimeType.split("/")[1]}`;
    const picture: Picture = { image, label, filename, alt: label, state: "new", src: "", width: 300, height: 200 };
    pictures.current.set(image, picture);
    return picture;
  };

  const load = useCallback(
    async (picture: Picture) => {
      if (picture.state === "loading" || picture.state === "ready") return;
      picture.state = "loading";
      redraw();
      try {
        const bytes = await read(picture.image);
        if (!bytes) throw new Error("No image");
        const src = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: picture.image.mimeType }));
        urls.current.push(src);
        const drawn = Object.assign(new Image(), { src });
        await drawn.decode();
        Object.assign(picture, { state: "ready", src, width: drawn.naturalWidth, height: drawn.naturalHeight });
      } catch {
        picture.state = "failed";
      }
      redraw();
    },
    [read],
  );
  return { of, load };
}
