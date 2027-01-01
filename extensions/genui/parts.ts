// Names what the pointer is on, so that another plugin, such as Annotate anything, can say which part of a card someone means.
// A plugin reads `data-genui-part` of an element and of the elements around it, inside `[data-genui-card]`.

const NAME = "data-genui-part";
const NAME_MAX = 80;
const own = (...names: string[]) => names.map((name) => `.openui-intelligent-${name}`).join();

const textOf = (element: Element) => element.getAttribute("aria-label") || ((element as HTMLElement).innerText ?? element.textContent ?? "");
const said = (text: string) => {
  const letters = [...text.replace(/\s+/g, " ").trim()];
  if (letters.length === 0) return "";
  return `“${letters.length <= NAME_MAX ? letters.join("") : `${letters.slice(0, NAME_MAX).join("").trimEnd()}…`}”`;
};
const labelIn = (element: Element) => said(textOf(element.querySelector(own("field-label", "slider-label")) ?? element));

type Named = readonly [selector: string, name: (element: Element, card: Element, selector: string) => string];

const words =
  (kind: string) =>
  (element: Element, card: Element, selector: string): string => {
    const text = said(textOf(element));
    if (text === "") return kind;
    const alike = [...card.querySelectorAll(selector)].filter((each) => each.textContent === element.textContent && each.ariaLabel === element.ariaLabel);
    return `${kind} ${text}${alike.length > 1 ? ` (${alike.indexOf(element) + 1} of ${alike.length})` : ""}`;
  };
/** One without words of its own gets a number when the card has more of them. */
const counted =
  (kind: string) =>
  (element: Element, card: Element, selector: string): string => {
    const alike = [...card.querySelectorAll(selector)];
    return alike.length > 1 ? `${kind} ${alike.indexOf(element) + 1}` : kind;
  };
const labelled = (kind: string) => (element: Element) => [kind, labelIn(element)].filter(Boolean).join(" ");

const isHeader = (row: Element) => row.closest("thead") !== null;
const placeIn = (element: Element) => [...(element.parentElement?.children ?? [])].indexOf(element);

/** The first that fits counts. The tags also cover what other plugins draw in a card. */
const NAMED: readonly Named[] = [
  [
    "[data-genui-chart]",
    (chart, card) => counted(chart.getAttribute("data-genui-chart") || "Chart")(chart, card, `[data-genui-chart="${chart.getAttribute("data-genui-chart")}"]`),
  ],
  ["[data-genui-screenshot]", counted("Screenshot")],
  ["[data-genui-screenshot] button[aria-pressed]", words("Note")],
  [own("card"), counted("Inner card")],
  ["table", counted("Table")],
  ["tr", (row) => (isHeader(row) ? "Header" : `Row ${placeIn(row) + 1}`)],
  [
    "td, th",
    (cell) => {
      const column = cell.closest("table")?.querySelector(`thead tr > :nth-child(${placeIn(cell) + 1})`);
      const text = said(textOf(cell));
      return column && column !== cell ? `${said(textOf(column)).slice(1, -1)}: ${text || "empty"}` : text;
    },
  ],
  [`${own("list")}, ul, ol`, counted("List")],
  ["li", (item) => `Item ${placeIn(item) + 1} ${said(textOf(item.querySelector(own("list-title")) ?? item))}`.trim()],
  [own("field"), labelled("Field")],
  [own("slider"), labelled("Slider")],
  [own("radio-group"), labelled("Choice")],
  [own("segmented-control"), counted("Choice")],
  [own("checkbox"), words("Checkbox")],
  [`label:has([role="radio"]), [role="radio"]:not(label *)`, words("Option")],
  [own("flashcard"), words("Flashcard")],
  [own("timer"), labelled("Timer")],
  [own("form"), counted("Form")],
  [own("pressable"), words("Option")],
  [own("badge"), words("Badge")],
  [own("icon-button"), words("Button")],
  [`button:not([role]), [role="button"]`, words("Button")],
  ["a[href]", words("Link")],
  [own("svg"), counted("Drawing")],
  [`${own("svg")} text`, words("Text")],
  ...["circle", "ellipse", "rect", "line", "path", "polyline", "polygon"].map(
    (shape): Named => [
      `${own("svg")} ${shape}`,
      (element) => {
        const alike = [...(element.closest("svg")?.querySelectorAll(shape) ?? [])];
        return `${shape[0]!.toUpperCase()}${shape.slice(1)}${alike.length > 1 ? ` ${alike.indexOf(element) + 1}` : ""}`;
      },
    ],
  ),
  [own("icon"), counted("Icon")],
  [own("math"), counted("Formula")],
  [`${own("code")}, pre:not(${own("code")} *)`, counted("Code")],
  [`${own("quote")}, blockquote`, words("Quote")],
  [`${own("title")}, h1, h2, h3, h4, h5, h6`, words("Title")],
  [`${own("text", "caption", "label")}, p`, words("Text")],
];

/** Names `target` and what is around it in `card`. Called again each time, because a card changes while it is used. */
export function nameParts(target: Element, card: Element): void {
  const around: Element[] = [];
  for (let element: Element | null = target; element && element !== card; element = element.parentElement) around.unshift(element);
  let above = "";
  for (const element of around) {
    const found = NAMED.find(([selector]) => element.matches(selector));
    if (found === undefined) continue;
    const name = found[1](element, card, found[0]);
    const text = said(textOf(element));
    // What fills a cell or a button is the same thing as that cell or button.
    if (name === "" || (text !== "" && above.includes(text))) {
      element.removeAttribute(NAME);
      continue;
    }
    if (element.getAttribute(NAME) !== name) element.setAttribute(NAME, name);
    above = name;
  }
}
