// From Lucide (ISC, see LICENSE).

function Icon({ paths }: { readonly paths: readonly string[] }) {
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
    >
      {paths.map((d) => (
        <path d={d} key={d} />
      ))}
    </svg>
  );
}

const PANEL = "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z";

/** Lucide's panel-left. */
export const PanelLeftIcon = () => <Icon paths={[PANEL, "M9 3v18"]} />;

/** Lucide's panel-right. */
export const PanelRightIcon = () => <Icon paths={[PANEL, "M15 3v18"]} />;

/** Lucide's arrow-left. */
export const BackIcon = () => <Icon paths={["m12 19-7-7 7-7", "M19 12H5"]} />;

/** Lucide's layout-grid. */
export const AppsIcon = () => (
  <Icon
    paths={[
      "M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z",
      "M15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z",
      "M15 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z",
      "M4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z",
    ]}
  />
);

/** Lucide's pin. */
export const PinIcon = () => (
  <Icon
    paths={[
      "M12 17v5",
      "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z",
    ]}
  />
);

/** Lucide's circle-dot. */
export const DotIcon = () => <Icon paths={["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"]} />;

/** Lucide's star. */
export const StarIcon = () => (
  <Icon
    paths={[
      "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z",
    ]}
  />
);
