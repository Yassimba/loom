import * as React from "react";
import { useEffect, useState } from "react";
import * as JsxRuntime from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import type { ECharts } from "./echarts.d.ts";
import type { OpenUi } from "./openui.d.ts";
import { SCRIPT_PATH, SCRIPT_VERSION } from "./vendor/address.ts";
import { ECHARTS_PATH, ECHARTS_VERSION } from "./vendor/echarts-address.ts";

const addScript = (src: string) =>
  new Promise((resolve, reject) => {
    const element = Object.assign(document.createElement("script"), { src });
    element.addEventListener("load", resolve);
    element.addEventListener("error", () => reject(new Error(`genui: ${src} did not load`)));
    document.head.append(element);
  });

async function loadOpenUi(): Promise<OpenUi> {
  // Updating the plugin runs this file again on the same page.
  if (globalThis.loomGenui?.openui) return globalThis.loomGenui.openui;
  globalThis.loomGenui = { host: { react: React, "react-dom": ReactDOM, "react-dom/client": ReactDOMClient, "react/jsx-runtime": JsxRuntime } };
  await addScript(`${SCRIPT_PATH}?${SCRIPT_VERSION}`);
  const { openui } = globalThis.loomGenui;
  if (!openui) throw new Error("genui: OpenUI did not start");
  return openui;
}

async function loadECharts(): Promise<ECharts> {
  if (!globalThis.loomGenuiECharts) await addScript(`${ECHARTS_PATH}?${ECHARTS_VERSION}`);
  if (!globalThis.loomGenuiECharts) throw new Error("genui: ECharts did not start");
  return globalThis.loomGenuiECharts;
}

/** Loads a library the first time a card wants it. It fails on a page that was open before GenUI had that library. */
const libraryHook = <L extends object>(load: () => Promise<L>, now: () => L | undefined) => {
  let loading: Promise<L> | undefined;
  return (wanted: boolean): L | "failed" | undefined => {
    const [library, setLibrary] = useState<L | "failed" | undefined>(now);
    useEffect(() => {
      if (!wanted) return;
      let gone = false;
      loading ??= load();
      loading.then(
        (loaded) => gone || setLibrary(loaded),
        () => {
          loading = undefined;
          if (!gone) setLibrary("failed");
        },
      );
      return () => {
        gone = true;
      };
    }, [wanted]);
    return library;
  };
};

export const useOpenUi = libraryHook(loadOpenUi, () => globalThis.loomGenui?.openui);
export const useECharts = libraryHook(loadECharts, () => globalThis.loomGenuiECharts);
