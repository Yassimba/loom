import { IconButton, ImageViewer } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { DownloadIcon, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./chat-images.module.css";
import { Filmstrip } from "./filmstrip.tsx";
import { messages } from "./messages.ts";
import { imagesByLine } from "./src/work.ts";
import { type AgentImage, useImages } from "./use-images.ts";
import { type Picture, type Pictures, usePictures } from "./use-pictures.ts";
import { useWorkLines } from "./use-work-lines.ts";

/** What shows before someone asks for the rest: images are large. */
const FIRST = 4;
const SHEET = "images";

export function ChatImages({ where: { session, conversation } }: ComposerButtonProps) {
  return session && conversation ? <InChat chat={conversation} key={`${session} ${conversation}`} session={session} /> : null;
}

function InChat({ session, chat }: { readonly session: SessionId; readonly chat: ConversationKey }) {
  const marker = useRef<HTMLSpanElement>(null);
  const { lines, found } = useWorkLines(marker);
  const { images, work, load } = useImages(session, chat);
  const pictures = usePictures(load);
  const [handle] = useState(() => ImageViewer.createHandle<Picture>());
  /** The images in the viewer. New ones in the chat do not move them. */
  const [opened, setOpened] = useState<readonly Picture[]>([]);
  const [index, setIndex] = useState(0);
  const sheet = useSheet();
  const isOpen = sheet.isOpen(SHEET);
  const setOpen = (open: boolean) => (open ? sheet.open(SHEET) : sheet.close());
  const byLine = useMemo(() => imagesByLine(images, lines, work), [images, lines, work]);
  // Without the marker, Roam gives this place in the message box no room.
  if (!found) return <span hidden ref={marker} />;
  // The oldest image names a line's images: new ones come before it, and the row can be replaced.
  return (
    <>
      {[...byLine].map(([{ row }, seen]) => (
        <InRow key={seen.at(-1)?.key} row={row}>
          <Images handle={handle} images={seen} onOpen={setOpened} pictures={pictures} viewed={isOpen ? opened[index] : undefined} />
        </InRow>
      ))}
      <Viewer handle={handle} index={index} isOpen={isOpen} onOpenChange={setOpen} onIndex={setIndex} opened={opened} pictures={pictures} />
    </>
  );
}

/** Puts its children at the end of a row that Roam draws. */
function InRow({ row, children }: { readonly row: HTMLElement; readonly children: ReactNode }) {
  const [place] = useState(() => document.createElement("div"));
  useLayoutEffect(() => {
    row.append(place);
    return () => place.remove();
  }, [row, place]);
  return createPortal(children, place);
}

type Handle = ReturnType<typeof ImageViewer.createHandle<Picture>>;

type ImagesProps = {
  readonly images: readonly AgentImage[];
  readonly pictures: Pictures;
  readonly handle: Handle;
  readonly onOpen: (pictures: readonly Picture[]) => void;
  /** What the viewer shows now. */
  readonly viewed: Picture | undefined;
};

function Images({ images, pictures: { of, load }, handle, onOpen, viewed }: ImagesProps) {
  const { t } = useMessages(messages);
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const showAll = () => {
    setAll(true);
    // The button that has the focus goes away.
    list.current?.focus({ preventScroll: true });
  };
  const each = images.map(of);
  // One more than fits needs no button: it takes the button's place.
  const shown = all || each.length <= FIRST + 1 ? each : each.slice(0, FIRST);
  // The viewer closes into the small image, so that has to be there.
  if (viewed && each.includes(viewed) && !shown.includes(viewed)) setAll(true);
  useEffect(() => {
    for (const picture of shown) if (picture.state === "new") void load(picture);
  });
  const more = each.length - shown.length;
  return (
    <ul aria-label={t("images")} className={styles.images} data-chat-images="" ref={list} tabIndex={-1}>
      {shown.map((picture, index) => (
        <li key={picture.image.key}>
          {picture.state === "ready" ? (
            <ImageViewer.Trigger className={styles.image} handle={handle} index={index} onClick={() => onOpen(each)} pictures={each} title={picture.label}>
              <img alt={picture.label} src={picture.src} />
              {picture.image.agent !== undefined && (
                <span aria-hidden="true" className={styles.agent}>
                  {picture.image.agent}
                </span>
              )}
            </ImageViewer.Trigger>
          ) : picture.state === "failed" ? (
            <button
              aria-label={t("failed", picture.label)}
              className={styles.image}
              onClick={() => void load(picture)}
              title={t("failed", picture.label)}
              type="button"
            >
              !
            </button>
          ) : (
            <span aria-busy="true" className={styles.image} title={picture.label} />
          )}
        </li>
      ))}
      {more > 0 && (
        <li>
          <button aria-label={t("more", more)} className={styles.image} onClick={showAll} type="button">
            +{more}
          </button>
        </li>
      )}
    </ul>
  );
}

type ViewerProps = {
  readonly handle: Handle;
  readonly pictures: Pictures;
  readonly opened: readonly Picture[];
  readonly index: number;
  readonly isOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onIndex: (index: number) => void;
};

function Viewer({ handle, pictures: { load }, opened, index, isOpen, onOpenChange, onIndex }: ViewerProps) {
  const { t } = useMessages(messages);
  return (
    <ImageViewer.Root handle={handle} index={index} onIndexChange={onIndex} onOpenChange={onOpenChange} open={isOpen}>
      <ImageViewer.Popup className={styles.viewer} data-chat-images-viewer="" label={(index, count) => t("place", index + 1, count)}>
        <ImageViewer.Picture<Picture> renderItem={(picture) => (picture.state === "ready" ? undefined : <Waiting load={load} picture={picture} />)} />
        <Caption />
        <ImageViewer.Actions>
          <Save />
        </ImageViewer.Actions>
        <ImageViewer.Close aria-label={t("close")} />
        <ImageViewer.Previous aria-label={t("previous")} />
        <ImageViewer.Next aria-label={t("next")} />
        {opened.length > 1 && <Filmstrip index={index} load={load} onIndex={onIndex} pictures={opened} />}
      </ImageViewer.Popup>
    </ImageViewer.Root>
  );
}

/** Stands in for an image that is not there yet, also for the ones beside the current one. */
function Waiting({ picture, load }: { readonly picture: Picture; readonly load: Pictures["load"] }) {
  useEffect(() => {
    if (picture.state === "new") void load(picture);
  });
  return <span className={styles.waiting}>{picture.state === "failed" ? "!" : "…"}</span>;
}

function Caption() {
  const { t } = useMessages(messages);
  const { picture, index, count } = ImageViewer.usePicture<Picture>();
  return (
    <p className={styles.caption}>
      {picture.label}
      {count > 1 && ` · ${t("place", index + 1, count)}`}
    </p>
  );
}

function Save() {
  const { t } = useMessages(messages);
  const { picture } = ImageViewer.usePicture<Picture>();
  const save = () => Object.assign(document.createElement("a"), { href: picture.src, download: picture.filename }).click();
  return (
    <IconButton aria-label={t("download")} disabled={picture.state !== "ready"} onClick={save}>
      <DownloadIcon />
    </IconButton>
  );
}
