import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useRef } from "react";
import styles from "./filmstrip.module.css";
import { messages } from "./messages.ts";
import type { Picture, Pictures } from "./use-pictures.ts";

type FilmstripProps = {
  readonly pictures: readonly Picture[];
  readonly index: number;
  readonly onIndex: (index: number) => void;
  readonly load: Pictures["load"];
};

/** All images of the viewer, small. The arrow keys of the viewer also work from here. */
export function Filmstrip({ pictures, index, onIndex, load }: FilmstripProps) {
  const { t } = useMessages(messages);
  const strip = useRef<HTMLUListElement>(null);
  const seen = useRef(false);
  useLayoutEffect(() => {
    const list = strip.current;
    const current = list?.children[index];
    if (!list || !(current instanceof HTMLElement)) return;
    const isStill = !seen.current || matchMedia("(prefers-reduced-motion: reduce)").matches;
    seen.current = true;
    list.scrollTo({ left: current.offsetLeft - (list.clientWidth - current.offsetWidth) / 2, behavior: isStill ? "instant" : "smooth" });
    if (list.contains(document.activeElement)) current.querySelector("button")?.focus({ preventScroll: true });
  }, [index]);
  return (
    <ul aria-label={t("all")} className={styles.strip} data-chat-images-strip="" ref={strip}>
      {pictures.map((picture, at) => (
        <li key={picture.image.key}>
          <Small isCurrent={at === index} load={load} onSelect={() => onIndex(at)} picture={picture} />
        </li>
      ))}
    </ul>
  );
}

type SmallProps = {
  readonly picture: Picture;
  readonly isCurrent: boolean;
  readonly onSelect: () => void;
  readonly load: Pictures["load"];
};

function Small({ picture, isCurrent, onSelect, load }: SmallProps) {
  const { t } = useMessages(messages);
  const button = useRef<HTMLButtonElement>(null);
  // Images are large, so one loads when it comes into view.
  useEffect(() => {
    if (!button.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting && picture.state === "new") void load(picture);
    });
    observer.observe(button.current);
    return () => observer.disconnect();
  }, [picture, load]);
  const isFailed = picture.state === "failed";
  const select = () => {
    onSelect();
    if (isFailed) void load(picture);
  };
  const label = isFailed ? t("failed", picture.label) : picture.label;
  return (
    <button
      aria-current={isCurrent}
      aria-label={label}
      className={styles.small}
      onClick={select}
      ref={button}
      tabIndex={isCurrent ? 0 : -1}
      title={label}
      type="button"
    >
      {picture.state === "ready" ? <img alt="" draggable={false} src={picture.src} /> : isFailed && "!"}
    </button>
  );
}
