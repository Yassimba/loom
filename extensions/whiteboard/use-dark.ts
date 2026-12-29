import { useSyncExternalStore } from "react";

const system = () => matchMedia("(prefers-color-scheme: dark)");

function subscribe(changed: () => void) {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ["data-color-scheme"] });
  const media = system();
  media.addEventListener("change", changed);
  return () => {
    observer.disconnect();
    media.removeEventListener("change", changed);
  };
}

const isDark = () => (document.documentElement.dataset.colorScheme ?? (system().matches ? "dark" : "light")) === "dark";

/** Whether Pi is dark: the person's choice, else their device's. */
export const useDark = () => useSyncExternalStore(subscribe, isDark);
