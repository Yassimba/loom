// Redraws Pi's icons as thin outlines. Pi offers no way to replace its icons, so this finds each one by its shape and draws ours in its
// place, before it is painted. React leaves the change alone, and turning the plugin off undoes it.

import { createElement, type IconNode, MessageCircle } from "lucide";
import { useLayoutEffect } from "react";
import { ICONS, keyOf } from "./icons.ts";

const LINE = {
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "1.5",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
};

/** An icon as a CSS image. Its lines are 1.5px wide at `size` px. */
function image(icon: IconNode, size: number): string {
  const { outerHTML } = createElement(icon, { stroke: "#000", "stroke-width": (1.5 * 24) / size });
  return `url("data:image/svg+xml,${encodeURIComponent(outerHTML)}")`;
}

/** Icons for the stylesheets, by the name of their CSS variable. */
const IMAGES = {
  "--frame-chat": image(MessageCircle, 16),
  "--frame-chat-phone": image(MessageCircle, 20),
  // Inside the round marks of `threads.css`.
  "--frame-check": image([["path", { d: "M7.5 12.5L10.7 15.6L16.5 9" }]], 16),
  "--frame-question": image([["path", { d: "M9.2 9.4A2.9 2.9 0 1 1 13.4 12C12.4 12.6 12 13.1 12 13.9M12 17.4V17.41" }]], 16),
  "--frame-alert": image([["path", { d: "M12 6.8V12.6M12 17V17.01" }]], 16),
};

export function Icons() {
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    for (const [name, value] of Object.entries(IMAGES)) style.setProperty(name, value);
    const undo = new WeakMap<Element, () => void>();
    const redraw = (svg: SVGSVGElement) => {
      const shape = svg.querySelector(":scope > path")?.getAttribute("d");
      const icon = shape ? ICONS[keyOf(shape)] : undefined;
      // A row that moves is seen again.
      if (icon === undefined || svg.hasAttribute("data-frame-icon")) return;
      const viewBox = svg.getAttribute("viewBox") ?? "";
      const old = [...svg.children].filter((child) => !child.hasAttribute("display"));
      const drawn = [...createElement(icon).children];
      for (const child of old) child.setAttribute("display", "none");
      for (const child of drawn) for (const [name, value] of Object.entries(LINE)) child.setAttribute(name, value);
      svg.append(...drawn);
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("data-frame-icon", "");
      undo.set(svg, () => {
        for (const child of drawn) child.remove();
        for (const child of old) child.removeAttribute("display");
        svg.setAttribute("viewBox", viewBox);
        svg.removeAttribute("data-frame-icon");
      });
    };
    const within = (node: ParentNode) => {
      for (const svg of node.querySelectorAll("svg")) redraw(svg);
    };
    within(document);
    const observer = new MutationObserver((changes) => {
      for (const { addedNodes } of changes)
        for (const node of addedNodes) {
          if (node instanceof SVGSVGElement) redraw(node);
          if (node instanceof Element) within(node);
        }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      for (const name of Object.keys(IMAGES)) style.removeProperty(name);
      for (const svg of document.querySelectorAll("svg[data-frame-icon]")) undo.get(svg)?.();
    };
  }, []);
  return null;
}
