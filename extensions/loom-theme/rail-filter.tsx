// The filter beside Search: shows the chats of one project only. Threads and Pi draw the rows, so a stylesheet hides the others by
// the project that `thread-marks.tsx` writes on each.

import { IconButton } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { CheckIcon, Menu, plugin, useMessages, usePageSlot, useSelection } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect } from "react";
import { FilterIcon } from "./apps-icons.tsx";
import { messages } from "./messages.ts";
import { Projects } from "./own.ts";

/** The project's id, or empty for all. Not stored, so a reload shows every chat again. */
export const OnlyProject = plugin("yassimba.loom-theme").pageSlot("only-project", { initial: "" });

const hidingAllBut = (project: string) => {
  const its = `li[data-loom-in="${CSS.escape(project)}"]`;
  const group = "nav[data-coding-rail] section[data-threads-group]";
  return `
    nav[data-coding-rail] li[data-loom-in]:not(${its}) { display: none !important; }
    ${group}:has(li[data-loom-in]):not(:has(${its})),
    nav[data-coding-rail] [data-coding-pinned]:has([data-coding-pinned-label]):not(:has(${its})) { display: none; }
    /* Threads counts the chats of every project. */
    ${group} > button > :nth-child(2):not([aria-hidden]) { visibility: hidden; }`;
};

export function RailFilter() {
  const { t } = useMessages(messages);
  const [only, setOnly] = usePageSlot(OnlyProject);
  const list = useSelection(Projects, { workspace: PI_WORKSPACE, screen: Projects.name });
  const projects = list.kind === "ready" ? list.rows : [];
  const chosen = projects.find(({ row }) => row === only);
  useLayoutEffect(() => {
    if (chosen === undefined) return;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(hidingAllBut(chosen.row));
    document.adoptedStyleSheets.push(sheet);
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
    };
  }, [chosen]);
  if (projects.length < 2) return null;
  const label = chosen === undefined ? t("filter") : t("filtered", chosen.name);
  return (
    <Menu.Root>
      <Menu.Trigger
        render={<IconButton aria-label={label} data-loom-filter={chosen === undefined ? "off" : "on"} density="compact" hierarchy="tertiary" title={label} />}
      >
        <FilterIcon />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4}>
          <Menu.Popup>
            {[{ row: "", name: t("allProjects") }, ...projects].map(({ row, name }) => (
              <Menu.Item closeOnClick icon={row === (chosen?.row ?? "") ? <CheckIcon /> : <span />} key={row} onClick={() => setOnly(row)}>
                {name}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
