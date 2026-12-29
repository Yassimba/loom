// Loads Excalidraw when the first board opens: its script is too big for every page to load.
import * as React from "react";
import { useEffect, useState } from "react";
import * as JsxRuntime from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import type { Engine } from "./excalidraw.d.ts";
import { SCRIPT_PATH } from "./vendor/address.ts";

let loading: Promise<Engine> | undefined;

async function load(): Promise<Engine> {
  // An update of the plugin runs this file again on the same page.
  if (globalThis.loomWhiteboard?.excalidraw) return globalThis.loomWhiteboard.excalidraw;
  globalThis.loomWhiteboard ??= {};
  globalThis.loomWhiteboard.host = { react: React, "react-dom": ReactDOM, "react-dom/client": ReactDOMClient, "react/jsx-runtime": JsxRuntime };
  await new Promise((resolve, reject) => {
    const element = Object.assign(document.createElement("script"), { src: SCRIPT_PATH });
    element.addEventListener("load", resolve);
    element.addEventListener("error", () => reject(new Error("whiteboard: Excalidraw did not load")));
    document.head.append(element);
  });
  const engine = globalThis.loomWhiteboard.excalidraw;
  if (!engine) throw new Error("whiteboard: Excalidraw did not start");
  // Not a <style>: the page's security rules refuse those.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(engine.css);
  document.adoptedStyleSheets.push(sheet);
  return engine;
}

/** Excalidraw, `undefined` while it loads, `"failed"` when it can't. */
export function useEngine(): Engine | "failed" | undefined {
  const [engine, setEngine] = useState<Engine | "failed" | undefined>(globalThis.loomWhiteboard?.excalidraw);
  useEffect(() => {
    let gone = false;
    loading ??= load();
    loading.then(
      (loaded) => gone || setEngine(loaded),
      () => {
        // The next board that opens tries again.
        loading = undefined;
        if (!gone) setEngine("failed");
      },
    );
    return () => {
      gone = true;
    };
  }, []);
  return engine;
}
