// The icons that our own parts draw, from Lucide.

import { Archive, ArrowLeft, CircleDot, type IconNode, LayoutGrid, PanelLeft, PanelRight, Pin, Star } from "lucide";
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
/** Gets the size and line width of the icons that `icons.tsx` draws. */
export const ArchiveIcon = icon(Archive, { "data-frame-icon": "", height: 20, width: 20 } as SVGProps<SVGSVGElement>);
