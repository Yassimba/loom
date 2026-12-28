import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { banner } from "./src/banner.ts";

export default function (pi: ExtensionAPI) {
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui" || !ctx.hasUI) return;
    ctx.ui.setHeader((_tui, theme) => ({
      render(width) {
        const labels = [
          theme.bold("Loom"),
          theme.fg("muted", "Skills, subagents and tools in one setup."),
          "",
          `${theme.bold("/roles")} ${theme.fg("dim", "Pick which skills are on.")}`,
        ];
        return banner(width, theme.bold("Loom"), labels, (line, columns) => truncateToWidth(line, columns, ""));
      },
      invalidate() {},
    }));
  });
}
