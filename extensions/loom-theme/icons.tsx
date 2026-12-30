// Pi's icons redrawn: thin outlines on a 24 grid in place of Material's filled shapes. The components are Pi's own, so
// each drawn icon is found by the shape it draws (`icons.ts`) and given another, before the frame it appears in paints.
// React keeps an attribute it has no change for, so the new shape stays; turning the plugin off puts the old one back.

import { useLayoutEffect } from "react";
import { ICONS, keyOf } from "./icons.ts";

/** Lucide's message-circle. */
const CHAT = "M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719";

const PATH = {
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "1.5",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
};

/** The chat icon as an image for the stylesheet, its lines 1.5px wide drawn at `size` px. */
function chat(size: number): string {
  const path = `<path d="${CHAT}" stroke-width="${(1.5 * 24) / size}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** Redraws every icon on the page, and each one that comes, while it is mounted. */
export function Icons() {
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    style.setProperty("--frame-chat", chat(16));
    style.setProperty("--frame-chat-phone", chat(20));
    const undo = new WeakMap<Element, () => void>();
    const redraw = (path: SVGPathElement) => {
      const svg = path.parentElement;
      const old = path.getAttribute("d");
      const next = old === null ? undefined : ICONS[keyOf(old)];
      if (old === null || next === undefined || svg === null) return;
      const viewBox = svg.getAttribute("viewBox") ?? "";
      // The Share glyph is a circle and two paths: the first path draws all of it now.
      const others = [...svg.children].filter((child) => child !== path && !child.hasAttribute("display"));
      for (const other of others) other.setAttribute("display", "none");
      undo.set(path, () => {
        svg.setAttribute("viewBox", viewBox);
        svg.removeAttribute("data-frame-icon");
        for (const other of others) other.removeAttribute("display");
        path.setAttribute("d", old);
        for (const name of Object.keys(PATH)) path.removeAttribute(name);
      });
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("data-frame-icon", "");
      path.setAttribute("d", next);
      for (const [name, value] of Object.entries(PATH)) path.setAttribute(name, value);
    };
    const within = (node: ParentNode) => {
      for (const path of node.querySelectorAll<SVGPathElement>("svg > path")) redraw(path);
    };
    within(document);
    const observer = new MutationObserver((changes) => {
      for (const { addedNodes } of changes) for (const node of addedNodes) if (node instanceof Element) within(node);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      style.removeProperty("--frame-chat");
      style.removeProperty("--frame-chat-phone");
      for (const path of document.querySelectorAll("svg > path")) undo.get(path)?.();
    };
  }, []);
  return null;
}
