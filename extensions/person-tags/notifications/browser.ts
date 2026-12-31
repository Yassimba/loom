import { invalid } from "@earendil-works/pi-roam/v1";
import { messages } from "../messages.ts";
import type { PushAddress } from "./contract.ts";
import { WORKER_PATH, WORKER_SCOPE } from "./worker-path.ts";

type HostWindow = { webkit?: { messageHandlers?: { piHost?: unknown } }; chrome?: { webview?: unknown } };

export function obstacle() {
  const { webkit, chrome } = window as HostWindow;
  if (webkit?.messageHandlers?.piHost || chrome?.webview) return "inApp";
  if (window.parent !== window) return location.hostname.endsWith(".rdtun.com") ? "radius" : "inFrame";
  if (!window.isSecureContext) return "insecure";
  // An iPad reports itself as a Mac with touch.
  const isApplePhone = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (isApplePhone && !matchMedia("(display-mode: standalone)").matches) return "homeScreen";
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) return "unsupported";
  return Notification.permission === "denied" ? "denied" : undefined;
}

/** May ask for permission, so call it first in a click handler. */
export async function subscribe(key: string): Promise<PushAddress> {
  if ((await Notification.requestPermission()) !== "granted") throw invalid("args", "person-tags: not allowed", { message: messages.message("denied") });
  try {
    const registration = await navigator.serviceWorker.register(WORKER_PATH, { scope: WORKER_SCOPE });
    await started(registration);
    const { pushManager } = registration;
    let subscription = await pushManager.getSubscription();
    if (subscription && base64url(subscription.options.applicationServerKey) !== key) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const { endpoint = "", keys } = subscription.toJSON();
    return { endpoint, p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" };
  } catch (error) {
    throw invalid("args", `person-tags: ${error}`, { message: messages.message("subscribeFailed") });
  }
}

export async function unsubscribe() {
  const registration = await navigator.serviceWorker.getRegistration(WORKER_SCOPE);
  // Without our own, the browser returns Pi's registration.
  if (registration?.scope.endsWith(WORKER_SCOPE)) await (await registration.pushManager.getSubscription())?.unsubscribe();
}

function started({ active, installing, waiting }: ServiceWorkerRegistration) {
  const worker = installing ?? waiting;
  if (active || !worker) return;
  return new Promise<void>((resolve, reject) => {
    worker.addEventListener("statechange", () => {
      if (worker.state === "activated") resolve();
      if (worker.state === "redundant") reject(Error("the background script did not start"));
    });
  });
}

const base64url = (bytes: ArrayBuffer | null) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes ?? new ArrayBuffer())))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
