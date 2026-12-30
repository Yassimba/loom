// Loads Excalidraw with the first board, because the script is too big for every page.
import * as React from "react";
import { useEffect, useState } from "react";
import * as JsxRuntime from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import type { Engine } from "./excalidraw.d.ts";
import { SCRIPT_PATH } from "./vendor/address.ts";

let loading: Promise<Engine> | undefined;

async function load(): Promise<Engine> {
  // A plugin update runs this file again on the same page.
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
  // The page's security rules block <style> elements.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(engine.css);
  document.adoptedStyleSheets.push(sheet);
  return engine;
}

export function useEngine(): Engine | "failed" | undefined {
  const [engine, setEngine] = useState<Engine | "failed" | undefined>(globalThis.loomWhiteboard?.excalidraw);
  useEffect(() => {
    let gone = false;
    loading ??= load();
    loading.then(
      (loaded) => gone || setEngine(loaded),
      () => {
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
