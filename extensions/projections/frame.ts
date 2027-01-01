// The empty page that a drawing is shown in. Pi's own page allows no scripts of others, so the drawing gets a page with
// rules of its own: sealed off from Pi, and without the network. Pi's page sends it the drawing.
import type { HttpRequest, HttpResponse } from "@earendil-works/pi-roam/v1/server";

const RULES = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: data:",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "connect-src 'none'",
  "worker-src blob: data:",
  "frame-src blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "sandbox allow-scripts",
].join("; ");

/** Projections says what is selected, but not when its details open or close. */
const TELL_DETAILS = `let open = false;
new MutationObserver(() => {
  const now = document.querySelector(".ph-detail-card") !== null;
  if (now !== open) parent.postMessage({ projectionsFrame: "details", isOpen: (open = now) }, "*");
}).observe(document, { childList: true, subtree: true });`;

const BODY = `<!doctype html><script>
addEventListener("message", ({ source, data }) => {
  const page = data?.projectionsPage;
  if (source !== parent || typeof page !== "string") return;
  const nonce = /'nonce-([\\w+/=-]+)'/.exec(page)?.[1] ?? "";
  document.open();
  document.write(page + '<script nonce="' + nonce + '">' + ${JSON.stringify(TELL_DETAILS)} + "</scr" + "ipt>");
  document.close();
});
parent.postMessage({ projectionsFrame: "empty" }, "*");
</script>`;

// No `frame-ancestors` in the rules: some drawings open a frame of their own, which inherits the rules, and Safari then
// refuses it because the page around it is sealed. `X-Frame-Options` is not inherited.
export const emptyFrame = async ({ framer }: Pick<HttpRequest, "framer">): Promise<HttpResponse> => ({
  kind: "html",
  body: BODY,
  headers: { "Content-Security-Policy": RULES, ...(!framer && { "X-Frame-Options": "SAMEORIGIN" }) },
});
