// Replaces <style>, which Pi's page blocks. Adds its text to the document as a stylesheet.
if (!customElements.get("loom-genui-style"))
  customElements.define(
    "loom-genui-style",
    class extends HTMLElement {
      #sheet = new CSSStyleSheet();
      #observer = new MutationObserver(() => this.#sheet.replaceSync(this.textContent));
      connectedCallback() {
        this.#sheet.replaceSync(this.textContent);
        document.adoptedStyleSheets.push(this.#sheet);
        this.#observer.observe(this, { characterData: true, childList: true, subtree: true });
      }
      disconnectedCallback() {
        this.#observer.disconnect();
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== this.#sheet);
      }
    },
  );

// Nested `@Each` can turn one line into millions of parts and freeze the chat each time it opens.
const EACH_MAX = 20_000;
let made = 0;
globalThis.loomGenui.each = () => {
  if (made === 0)
    queueMicrotask(() => {
      made = 0;
    });
  made += 1;
  if (made > EACH_MAX) throw new Error("genui: this card is too big");
};
