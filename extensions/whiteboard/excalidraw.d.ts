// What vendor/excalidraw.js.gz puts on the page, typed by the package it is made from.
import type * as Excalidraw from "@excalidraw/excalidraw";

declare global {
  var loomWhiteboard: { host?: Record<string, unknown>; excalidraw?: Engine } | undefined;
}
type Names = "Excalidraw" | "MainMenu" | "CaptureUpdateAction" | "exportToCanvas" | "reconcileElements" | "restoreElements" | "zoomToFitBounds";
export type Engine = Pick<typeof Excalidraw, Names> & { readonly css: string };
