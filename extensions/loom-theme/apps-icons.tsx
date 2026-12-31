// The icons that our own parts draw, from Lucide.

import { Archive, ArrowLeft, CircleDot, type IconNode, Image, LayoutDashboard, LayoutGrid, PanelLeft, PanelRight, Pin, Star } from "lucide";
import { createElement, type SVGProps } from "react";

const icon = (nodes: IconNode, own?: SVGProps<SVGSVGElement>) =>
  function Icon() {
    return (
      <svg
        aria-hidden="true"
        fill="none"
        height="1em"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.5"
        viewBox="0 0 24 24"
        width="1em"
        {...own}
      >
        {nodes.map(([tag, attributes], key) => createElement(tag, { ...attributes, key }))}
      </svg>
    );
  };

export const PanelLeftIcon = icon(PanelLeft);
export const PanelRightIcon = icon(PanelRight);
export const BackIcon = icon(ArrowLeft);
export const AppsIcon = icon(LayoutGrid);
export const PinIcon = icon(Pin);
export const DotIcon = icon(CircleDot);
export const StarIcon = icon(Star);
export const PictureIcon = icon(Image);
export const CardIcon = icon(LayoutDashboard);
/** As Threads draws it. */
export const PullIcon = icon([
  ["circle", { cx: "6", cy: "5.5", r: "2.5" }],
  ["circle", { cx: "18", cy: "18.5", r: "2.5" }],
  ["path", { d: "M6 8v13M6 9c0 6 4 9.5 9.5 9.5" }],
]);
/** Gets the size and line width of the icons that `icons.tsx` draws. */
export const ArchiveIcon = icon(Archive, { "data-frame-icon": "", height: 20, width: 20 } as SVGProps<SVGSVGElement>);
