// The apps' icons: Lucide's (ISC, see LICENSE), drawn as the bundle's other plugins draw theirs (thin
// outlines on a 24 grid), their boxes as paths.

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

/** Lucide's panel-left: the sidebar's toggle. */
export const PanelLeftIcon = () => <Icon paths={[PANEL, "M9 3v18"]} />;

/** Lucide's panel-right: the right panel's toggle. */
export const PanelRightIcon = () => <Icon paths={[PANEL, "M15 3v18"]} />;

/** Lucide's layout-grid: the launcher. */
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

/** Lucide's circle-dot: a chat marked as unread. */
export const DotIcon = () => <Icon paths={["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"]} />;
