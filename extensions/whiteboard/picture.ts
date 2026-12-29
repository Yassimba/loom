import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Region } from "./contract.ts";
import type { Engine } from "./excalidraw.d.ts";
import { drawn, type Element, extent } from "./src/elements.ts";

const SIDE = 1_600;
const DATA_MAX = 850_000;

/** `region` of the board as a JPEG in base64, for the agent. */
export async function picture(engine: Engine, api: ExcalidrawImperativeAPI, region: Region): Promise<string | null> {
  const elements = api.getSceneElements();
  // Excalidraw draws all of what it gets, from a corner it chooses: an unseen rectangle around everything makes that
  // corner known, and the region is cut out after.
  const all = extent(elements as unknown as Element[]);
  const x = Math.min(all.x, region.x) - 100;
  const y = Math.min(all.y, region.y) - 100;
  const w = Math.max(all.x + all.width, region.x + region.width) + 100 - x;
  const h = Math.max(all.y + all.height, region.y + region.height) + 100 - y;
  const around = { ...drawn([{ kind: "rectangle", x, y, w, h }], []).elements[0]!, opacity: 0 } as unknown as ExcalidrawElement;
  // A browser draws at most so much on one canvas.
  const scale = Math.min(2, SIDE / region.width, SIDE / region.height, 12_000 / w, 12_000 / h);
  const whole = await engine.exportToCanvas({
    elements: [around, ...elements] as Parameters<Engine["exportToCanvas"]>[0]["elements"],
    files: api.getFiles(),
    appState: { exportBackground: true, viewBackgroundColor: "#ffffff", exportWithDarkMode: false },
    exportPadding: 0,
    getDimensions: (width: number, height: number) => ({ width: width * scale, height: height * scale, scale }),
  });
  for (let size = 1; size > 0.2; size *= 0.7) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(region.width * scale * size));
    canvas.height = Math.max(1, Math.round(region.height * scale * size));
    const from = [(region.x - x) * scale, (region.y - y) * scale, region.width * scale, region.height * scale] as const;
    canvas.getContext("2d")!.drawImage(whole, ...from, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.85).split(",")[1]!;
    if (data.length <= DATA_MAX) return data;
  }
  return null;
}
