// The icons that our own parts draw, from Lucide.

import {
  Archive,
  ArrowLeft,
  AtSign,
  CircleCheck,
  CircleDot,
  CircleStop,
  FoldVertical,
  GitCommitVertical,
  type IconNode,
  LayoutDashboard,
  LayoutGrid,
  ListFilter,
  PanelLeft,
  PanelRight,
  Pin,
  Star,
  TriangleAlert,
  Upload,
} from "lucide";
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
export const TagIcon = icon(AtSign);
export const CardIcon = icon(LayoutDashboard);
export const CommitIcon = icon(GitCommitVertical);
export const PushIcon = icon(Upload);
export const FailedIcon = icon(TriangleAlert);
export const StoppedIcon = icon(CircleStop);
export const SummaryIcon = icon(FoldVertical);
export const BeadDoneIcon = icon(CircleCheck);
export const BeadIcon = icon([
  ["circle", { cx: "12", cy: "12", r: "9.5" }],
  ["circle", { cx: "12", cy: "12", r: "4" }],
]);
/** As Threads draws it. */
export const PullIcon = icon([
  ["circle", { cx: "6", cy: "5.5", r: "2.5" }],
  ["circle", { cx: "18", cy: "18.5", r: "2.5" }],
  ["path", { d: "M6 8v13M6 9c0 6 4 9.5 9.5 9.5" }],
]);
/** Gives an icon the size and line width of those that `icons.tsx` draws. */
const LIKE_PI = { "data-frame-icon": "", height: 20, width: 20 } as SVGProps<SVGSVGElement>;
export const ArchiveIcon = icon(Archive, LIKE_PI);
export const FilterIcon = icon(ListFilter, LIKE_PI);
