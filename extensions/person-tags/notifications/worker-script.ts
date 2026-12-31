import { OPEN_MESSAGE } from "./worker-path.ts";

export const WORKER_SCRIPT = `
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("push", (event) => {
  const { title, body, tag, navigate } = event.data.json().notification;
  event.waitUntil(self.registration.showNotification(title, { body, tag, data: navigate, icon: "/icons/icon-192.png" }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data;
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const page = pages.find((page) => page.frameType === "top-level");
    if (!page) return self.clients.openWindow(url);
    page.postMessage({ type: ${JSON.stringify(OPEN_MESSAGE)}, url });
    return page.focus();
  })());
});
`;
