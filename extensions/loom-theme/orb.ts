// Draws the orb that InNeR shows while it solves a load flow in place of Pi's working mark. Pi's `WorkingMark` can be
// replaced, but the line of a running chat doesn't use it, so this puts a canvas in every mark on the page instead.

import { useEffect } from "react";
import { MODE_FRAMES, paintFrame, resolvePreset } from "thinking-orbs/engine";

// The engine's small size, for its number and weight of dots.
const TUNED = 20;
// Pi's mark. The dots move closer but stay as large: the ball gets as wide as the icons around it, and no dot fades.
const SIZE = 16;
const CLOSER = SIZE / TUNED;
const STILL_SECONDS = 0.6;
// InNeR's blue. It is too dark for a dark page, which gets the engine's light dots.
const BLUE = { r: 0x17, g: 0x47, b: 0x88 };
const { mode, opts, speed } = resolvePreset("solving", TUNED);

function isDark(): boolean {
  const chosen = document.documentElement.dataset.colorScheme;
  return chosen === undefined ? matchMedia("(prefers-color-scheme: dark)").matches : chosen === "dark";
}

function canvasIn(mark: Element): HTMLCanvasElement {
  const existing = mark.querySelector<HTMLCanvasElement>("[data-loom-orb]");
  if (existing !== null) return existing;
  const canvas = document.createElement("canvas");
  canvas.dataset.loomOrb = "";
  mark.append(canvas);
  return canvas;
}

export function WorkingOrbs() {
  useEffect(() => {
    const orbs = new Set<HTMLCanvasElement>();
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let next: number | undefined;

    const draw = () => {
      next = undefined;
      const frame = MODE_FRAMES[mode](TUNED, still.matches ? STILL_SECONDS : (performance.now() / 1000) * speed, opts);
      for (const dot of frame.dots) {
        dot.x *= CLOSER;
        dot.y *= CLOSER;
      }
      const dark = isDark();
      const pixels = Math.round(SIZE * devicePixelRatio);
      for (const orb of orbs) {
        if (orb.closest("[data-working]") === null || !orb.isConnected) {
          orbs.delete(orb);
          continue;
        }
        const pen = orb.getContext("2d");
        if (pen === null) continue;
        if (orb.width !== pixels) orb.width = orb.height = pixels;
        const scale = pixels / SIZE;
        pen.setTransform(scale, 0, 0, scale, 0, 0);
        pen.clearRect(0, 0, SIZE, SIZE);
        paintFrame(pen, frame, dark, dark ? undefined : BLUE);
      }
      if (orbs.size > 0 && !still.matches) next = requestAnimationFrame(draw);
    };

    const add = (mark: Element) => {
      orbs.add(canvasIn(mark));
      next ??= requestAnimationFrame(draw);
    };
    const start = ({ animationName, target }: AnimationEvent) => {
      if (animationName === "loom-orb-start" && target instanceof Element) add(target);
    };
    document.addEventListener("animationstart", start);
    for (const mark of document.querySelectorAll("span[aria-hidden][data-working]")) add(mark);
    return () => {
      document.removeEventListener("animationstart", start);
      if (next !== undefined) cancelAnimationFrame(next);
      for (const orb of document.querySelectorAll("[data-loom-orb]")) orb.remove();
    };
  }, []);
  return null;
}
