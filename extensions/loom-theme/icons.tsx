// Redraws Pi's icons as thin outlines. Pi offers no way to replace its icons, so this finds each one by its shape and draws ours in its
// place, before it is painted. React leaves the change alone, and turning the plugin off undoes it.

import { createElement, MessageCircle } from "lucide";
import { useLayoutEffect } from "react";
import { ICONS, keyOf } from "./icons.ts";

const LINE = {
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "1.5",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
};

/** The chat icon as a CSS image. Its lines are 1.5px wide at `size` px. */
function chat(size: number): string {
  const { outerHTML } = createElement(MessageCircle, { stroke: "#000", "stroke-width": (1.5 * 24) / size });
  return `url("data:image/svg+xml,${encodeURIComponent(outerHTML)}")`;
}

export function Icons() {
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    style.setProperty("--frame-chat", chat(16));
    style.setProperty("--frame-chat-phone", chat(20));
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
      style.removeProperty("--frame-chat");
      style.removeProperty("--frame-chat-phone");
      for (const svg of document.querySelectorAll("svg[data-frame-icon]")) undo.get(svg)?.();
    };
  }, []);
  return null;
}
