import { Button, ImageViewer, type ImageViewerItem } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, lastName, type SessionId, type Static } from "@earendil-works/pi-roam/v1";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { ErrorLine, useHeld, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, createContext, useContext, useEffect, useId, useState } from "react";
import { COLORS, DANGER } from "./chart-options.ts";
import type { RendererProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import type { Picture, Pictures } from "./own.ts";
import styles from "./screenshot.module.css";
import type { Screenshot } from "./screenshot.ts";

const NO_FIELDS = [] as const;
const MARKS = { info: COLORS[0], success: COLORS[1], warning: COLORS[3], danger: DANGER } as const;
/** A taller picture gets its notes beside it. */
const HEIGHT_MAX = 520;

export const CardPictures = createContext<Pictures | undefined>(undefined);

type Parameters = Static<typeof Screenshot.parameters>;
type Note = NonNullable<Parameters["notes"]>[number];

const markOf = (note: Note) => ({ "--mark": colorOf(note) }) as CSSProperties;
const colorOf = ({ color = "info" }: Note) => MARKS[color];
const isPoint = ({ width, height }: Note) => !width || !height;

export function ScreenshotView({ parameters: { path, notes = [], ...rest }, session, set }: RendererProps<Parameters, undefined>) {
  const { t } = useMessages(messages);
  const picked = rest.picked || undefined;
  const pictures = useContext(CardPictures);
  const picture = pictures?.files[path];
  if (!pictures || !picture) return <ErrorLine text={t("noPicture", lastName(path))} />;
  const pick = (number: number) => set("picked", (picked === number ? "" : number) as number);
  const { width, height } = picture;
  const shown = Math.min(width, Math.round((HEIGHT_MAX * width) / height));
  return (
    <div className={styles.screenshot} data-genui-screenshot>
      <div className={styles.frame} style={{ aspectRatio: `${width} / ${height}`, width: shown }}>
        <Loaded machine={pictures.machine} name={lastName(path)} notes={notes} picture={picture} session={session} />
        {notes.map((note, at) => (
          <button
            aria-label={`${at + 1}. ${note.title}`}
            aria-pressed={picked === at + 1}
            className={isPoint(note) ? styles.point : styles.box}
            data-faded={picked !== undefined && picked !== at + 1 ? "" : undefined}
            key={at}
            onClick={() => pick(at + 1)}
            style={{
              left: `${note.x}%`,
              top: `${note.y}%`,
              ...(!isPoint(note) && { width: `${Math.min(note.width ?? 0, 100 - note.x)}%`, height: `${Math.min(note.height ?? 0, 100 - note.y)}%` }),
              ...markOf(note),
            }}
            type="button"
          >
            <span className={styles.number}>{at + 1}</span>
          </button>
        ))}
      </div>
      {notes.length > 0 && (
        <ol className={styles.notes}>
          {notes.map((note, at) => (
            <li key={at}>
              <button
                aria-pressed={picked === at + 1}
                className={styles.note}
                data-faded={picked !== undefined && picked !== at + 1 ? "" : undefined}
                onClick={() => pick(at + 1)}
                type="button"
              >
                <span className={styles.number} style={markOf(note)}>
                  {at + 1}
                </span>
                <span>
                  <strong>{note.title}</strong>
                  {note.text && <span className={styles.text}>{note.text}</span>}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

type LoadedProps = {
  readonly session: SessionId;
  readonly machine: Pictures["machine"];
  readonly picture: Picture;
  readonly name: string;
  readonly notes: readonly Note[];
};
type Outcome = { readonly src: string } | { readonly error: string };

/** Read with the rights of the person who looks. */
function Loaded({ session, machine, picture: { path, width, height }, name, notes }: LoadedProps) {
  const { t } = useMessages(messages);
  const held = useHeld(Files, { workspace: session, machine }, NO_FIELDS);
  const [outcome, setOutcome] = useState<Outcome>();
  const files = held.kind === "ready" ? held.held.plain : undefined;
  const isReady = files !== undefined;
  useEffect(() => {
    if (!files) return;
    let src: string | undefined;
    let gone = false;
    const load = async () => {
      const { url } = await files.download({ path, lasts: "once" }, BACKGROUND_CONTEXT);
      const response = await fetch(url);
      if (!response.ok) throw new Error(t("noPicture", name));
      const bytes = await response.blob();
      if (gone) return;
      src = URL.createObjectURL(bytes);
      setOutcome({ src });
    };
    load().catch((error: unknown) => gone || setOutcome({ error: error instanceof Error ? error.message : String(error) }));
    return () => {
      gone = true;
      if (src) URL.revokeObjectURL(src);
    };
  }, [isReady, path]);
  if (held.kind === "failed") return <ErrorLine text={held.error} />;
  if (held.kind === "unavailable") return <ErrorLine text={held.why ?? t("noPicture", name)} />;
  if (!outcome) return <p aria-busy="true">{t("loading")}</p>;
  if ("error" in outcome) return <ErrorLine text={outcome.error} />;
  return (
    <>
      <img alt={name} className={styles.picture} src={outcome.src} />
      <Larger height={height} name={name} notes={notes} src={outcome.src} width={width} />
    </>
  );
}

type LargerProps = { readonly src: string; readonly width: number; readonly height: number; readonly name: string; readonly notes: readonly Note[] };

/** Pi's own viewer shows only a picture, so the marks are drawn on a copy. */
function Larger({ src, width, height, name, notes }: LargerProps) {
  const { t } = useMessages(messages);
  const sheet = useSheet();
  const id = useId();
  const [handle] = useState(() => ImageViewer.createHandle<ImageViewerItem>());
  const [marked, setMarked] = useState<string>();
  useEffect(() => () => void (marked && URL.revokeObjectURL(marked)), [marked]);
  const open = async ({ currentTarget }: { currentTarget: HTMLElement }) => {
    const drawn = marked ?? URL.createObjectURL(await withMarks(src, width, height, notes));
    setMarked(drawn);
    handle.open({ pictures: [{ src: drawn, width, height, alt: name, filename: name }], index: 0 }, currentTarget);
  };
  return (
    <>
      <span className={styles.larger}>
        <Button onClick={open} density="compact" hierarchy="tertiary">
          {t("larger")}
        </Button>
      </span>
      <ImageViewer.Root handle={handle} onOpenChange={(next) => (next ? sheet.open(id) : sheet.close())} open={sheet.isOpen(id)}>
        <ImageViewer.Popup label={() => name}>
          <ImageViewer.Picture />
          <ImageViewer.Close aria-label={t("close")} />
        </ImageViewer.Popup>
      </ImageViewer.Root>
    </>
  );
}

async function withMarks(src: string, width: number, height: number, notes: readonly Note[]): Promise<Blob> {
  const picture = new Image();
  picture.src = src;
  await picture.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("genui: this browser can't draw");
  pen.drawImage(picture, 0, 0, width, height);
  const unit = Math.max(width, height) / 100;
  pen.font = `600 ${unit * 1.6}px sans-serif`;
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  notes.forEach((note, at) => {
    const [x, y] = [(note.x / 100) * width, (note.y / 100) * height];
    pen.strokeStyle = colorOf(note);
    pen.fillStyle = colorOf(note);
    pen.lineWidth = unit * 0.3;
    if (!isPoint(note)) pen.strokeRect(x, y, ((note.width ?? 0) / 100) * width, ((note.height ?? 0) / 100) * height);
    pen.beginPath();
    pen.arc(x, y, unit * 1.3, 0, Math.PI * 2);
    pen.fill();
    pen.fillStyle = "#fff";
    pen.fillText(String(at + 1), x, y);
  });
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("genui: this picture can't be drawn"))), "image/png"),
  );
}
