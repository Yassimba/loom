import type { Catalog } from "./catalog.ts";
import { signatureOf } from "./signature.ts";

const BASICS = `card is openui-lang. One \`name = Expression\` per line. First line \`root = Col([...])\`. Every name used has its own \`name =\` line, nothing defined goes unused.
Args positional, in order shown. null skips, trailing optional omitted. ? = optional, name:a|b = allowed strings, [x] = always a list, $v = $variable the input writes.
\`$x = literal\` → live state, only for what user changes. Computed → plain name, no $.
Values: "text" 1 true null [list] {key: value}. Ops: + - * / % == != > < >= <= && || ! a ? b : c, also between components. "text" + $x joins text only, never lists. list[0], row.field, rows.field → that field from every row.
Col([children], gap?, align?) Row([children], gap?, align?:start|center|end|stretch, justify?:start|center|end|between, wrap?) Card([children], variant?:outline|soft, gap?, padding?)
Title(text, size?:sm|md|lg|xl|2xl|3xl, color?) md card heading, 2xl big number.
Text(text, size?:xs|sm|md|lg, color?, weight?:normal|medium|semibold, italic?, lineThrough?) Text("Tip", "sm", "muted"), Text("Tip", null, null, "semibold"). Bigger than lg → Title.
Button(label, action?, variant?:solid|outline|soft|ghost, color?:primary|danger|success, size?:sm|md|lg, icon?, disabled?, block?)
Actions: @Set($v, value) @Reset($v) @OpenUrl(url) @ToAssistant("short first-person message"). Several → Action([@Set(...), @Set(...)]), no @ on Action. @ToAssistant only for what card cannot compute.
@Each(list, "x", expr) x only inside expr. @Format(n, number|currency|percent|compact?, decimals?, "EUR"?) @Round(n, decimals?) @Sum(list) @Count(list)
@Filter(rows, field, "=="|"!="|">"|"<"|"contains", value) @Sort(rows, field, asc|desc?) @GroupBy(rows, key, field, sum|avg|count) → {key, value} rows. Edit $items: @Set($items, @Append($items, {id: ..., text: $new, done: false})) @Set($items, @Remove($items, "id", x.id)) @Set($items, @Update($items, "id", x.id, "done", !x.done))
gap, padding: number of 4px steps, 1-2 inside group, 3-4 between blocks, unset on root and Card. radius sm|md|lg|xl|full|px. color ink|muted|surface|info|success|warning|danger|purple|chart1..chart6|CSS. Icons: lucide names.

root = Col([Title("Pasta night", "lg"), card])
$guests = 4
lines = @Each([{name: "spaghetti", qty: 100}, {name: "tomatoes", qty: 80}], "i", Text(i.qty * $guests + " g " + i.name, "sm"))
card = Card([Row([Button("Fewer", @Set($guests, $guests - 1)), Text($guests + " guests"), Button("More", @Set($guests, $guests + 1))], 2, "center"), Col(lines, 1), Button("Order it", @ToAssistant("Order this"))])`;

const PARTS = {
  Box: `Box([children], direction?:row|col, gap?, padding?, background?, radius?, border?, width?, height?, flex?, align?, justify?, wrap?)`,
  Grid: `Grid([children], columns?, minChildWidth?, gap?)`,
  Carousel: `Carousel([children], itemWidth?, gap?)`,
  Divider: `Divider()`,
  Spacer: `Spacer() fills free space in Row`,
  Caption: `Caption(text, color?)`,
  Label: `Label(text)`,
  Badge: `Badge(text, color?:neutral|info|success|warning|danger|purple|pink, icon?)`,
  Icon: `Icon(name, size?:sm|md|lg|xl, color?)`,
  Link: `Link(text, url)`,
  Markdown: `Markdown(text)`,
  Quote: `Quote(text, cite?)`,
  Code: `Code(code, language?)`,
  Math: `Math(tex, inline?) double backslashes`,
  List: `List([items], marker?:bullet|number|none, timeline?) ListItem(title, description?, iconOrShortText?, [children]?)`,
  IconButton: `IconButton(icon, action, label?, variant?:outline|ghost|solid)`,
  Pressable: `Pressable([children], action, selected?, padding?, background?, radius?) → any content clickable`,
  Form: `Form([children]) → submit Button's @ToAssistant sends all field values`,
  Input: `Input($v, label?, type?:text|number, placeholder?, rules?) number → @Default($v, 0) in maths`,
  TextArea: `TextArea($v, label?, placeholder?, rows?, rules?)`,
  Select: `Select($v, options, label?, placeholder?, rules?)`,
  RadioGroup: `RadioGroup($v, options, label?, variant?:list|pills|cards, rules?)`,
  SegmentedControl: `SegmentedControl($v, options, block?, onChange?, label?) 2-4 options`,
  Checkbox: `Checkbox($v, label, lineThrough?, rules?)`,
  Slider: `Slider($v, min, max, step?, label?, unit?, [{value, label}]?)`,
  DatePicker: `DatePicker($v, label?, min?, max?, rules?)`,
  Timer: `Timer($seconds, label?) counts down to 0. $seconds must be a $variable`,
  Table: `Table(columns, rows) rows = lists of cells, cell may be component, units in header`,
  Flashcard: `Flashcard(front, back, hint?)`,
  Celebration: `Celebration(when) confetti`,
  Drawing: `Svg([shapes], viewBox, label, width?, height?) ~240 wide, few shapes. Outline only → fill null: Circle(50, 50, 20, null, "ink", 2).
Circle(cx, cy, r, fill?, stroke?, strokeWidth?, opacity?) Ellipse(cx, cy, rx, ry, fill?, stroke?, strokeWidth?, opacity?) Rect(x, y, width, height, fill?, stroke?, strokeWidth?, opacity?, rx?) Path(d, fill?, stroke?, strokeWidth?, opacity?) Polyline(points, fill?, stroke?, strokeWidth?, opacity?) Polygon(points, fill?, stroke?, strokeWidth?, opacity?) points "0,0 10,5". Line(x1, y1, x2, y2, stroke?, strokeWidth?, opacity?) SvgText(text, x, y, size?:px, fill?, anchor?:start|middle|end, weight?:normal|medium|semibold) G([shapes], transform?, opacity?)`,
  lists: `Lists: @Each(list, "x", expr) x only inside expr. @Count @First @Last @Reverse @Unique @Flatten @Shuffle @Pick (list) @Append @Prepend @Toggle @Includes @IndexOf (list, item) @Concat(a, b) @RemoveAt(list, i) @Take(list, n) @Slice(list, from, to?) @Chunk(list, size) @Range(from, to, step?) to excluded. @Join(list, sep?, field?)
Edit list → @Set($items, @Append($items, {...})).
Checkbox and other inputs can't write a row's field. Tick rows → $got = [] and Pressable([Row([Icon(@Includes($got, x.name) ? "square-check" : "square"), Text(x.name)], 2, "center")], @Set($got, @Toggle($got, x.name)), @Includes($got, x.name), 3). Count @Count($got), text @Join($got, ", ").
Rows: @Filter(rows, field, "=="|"!="|">"|"<"|">="|"<="|"contains", value) @Sort(rows, field, asc|desc?) @Top(rows, field, n, desc|asc?) @Find @Remove (rows, field, value) @Update(rows, field, value, setField, setValue) @Between(rows, field, min?, max?) @Cumulative(rows, field) @MovingAvg(rows, field, window)`,
  stats: `→ {key, value} rows: @GroupBy(rows, key, field?, agg?) @Bucket(rows, dateField, day|week|month, field?, agg?) @Histogram(numbers, bins, min?, max?). @Pivot(rows, rowKey, colKey, field?, agg?) → key + one column per colKey. agg sum|avg|count|min|max.
Numbers: @Sum @Avg @Min @Max @Stats (list) stats → {count, min, max, mean, median, stdev}. @Round(n, decimals?) @Abs @Floor @Ceil @Sqrt (n) @Pow(a, b) @Clamp(n, min, max) @Percent(part, total) @Change(now, before) @Lerp(a, b, t) @Random(min, max, integer?) @Allocate(total, weights, decimals?) @Payment(principal, ratePercentPerPeriod, periods) @Convert(n, fromUnit, toUnit) @Default(value, fallback)
@Percent unrounded → @Format(@Percent(a, b), "percent"). @Random, @Pick, @Shuffle only inside @Set.`,
  text: `Text: @Format(n, number|currency|percent|compact?, decimals?, "EUR"?) @Plural(n, word) → "3 guests". @Pad(value, length, char?) @Upper @Lower @Trim @Capitalize (text) @Split(text, sep?) @Replace(text, find, with) @Duration(seconds, short|clock?) @MixColor(hexA, hexB, t)`,
  dates: `Dates "YYYY-MM-DD": @Today() @Now() @AddDays @AddMonths (date, n) @DaysBetween @MonthsBetween (from, to) @StartOf(date, week|month|year) @FormatDate(date, date|short|long|weekday|month|time|datetime|iso?)
Compare dates → @DaysBetween(a, b) > 0.`,
} as const;
type Own = keyof typeof PARTS;

const INSIDE: Readonly<Record<string, Own>> = { ListItem: "List", Svg: "Drawing" };
const ALWAYS = ["Col", "Row", "Card", "Title", "Text", "Button"];
const isOwn = (name: string): name is Own => Object.hasOwn(PARTS, name);
/** Whether the first argument is a `$variable` that the part writes. */
export const isInput = (name: string): boolean => isOwn(name) && PARTS[name].startsWith(`${name}($`);
export const isPart = (name: string): boolean => isOwn(name) || ALWAYS.includes(name);

const NOTES: readonly { of: readonly Own[]; text: string }[] = [
  {
    of: ["Select", "RadioGroup", "SegmentedControl"],
    text: `options: "text" or {value, label, description?}, description only in RadioGroup cards. Picked value is string → $x * 1 before adding.`,
  },
  {
    of: ["Input", "TextArea", "Select", "RadioGroup", "Checkbox", "DatePicker"],
    text: `rules {required, min, max, minLength, maxLength, email, url, numeric, pattern}.`,
  },
];

export const PART_NAMES = Object.keys(PARTS).filter((name) => /^[A-Z]/.test(name));

export function askedParts(names: readonly string[], { entries }: Catalog): { parts: string[]; unknown: string[] } {
  const parts = names.map((name) => INSIDE[name] ?? name).filter((name) => !ALWAYS.includes(name));
  const isKnown = (name: string) => isOwn(name) || entries.has(name);
  return { parts: parts.filter(isKnown), unknown: parts.filter((name) => !isKnown(name)) };
}

export function guideFor(asked: readonly string[], read: { readonly any: boolean; readonly parts: ReadonlySet<string> }, { entries }: Catalog): string {
  const fresh = [...new Set(asked)].filter((part) => entries.has(part) || !read.parts.has(part));
  const has = (parts: Iterable<string>, of: readonly string[]) => [...parts].some((part) => of.includes(part));
  const notes = NOTES.filter(({ of }) => has(fresh, of) && !has(read.parts, of));
  const lines = fresh.flatMap((part) => {
    const entry = entries.get(part);
    return entry ? [signatureOf(entry.component)] : isOwn(part) ? [PARTS[part]] : [];
  });
  return [...(read.any ? [] : [BASICS]), ...lines, ...notes.map(({ text }) => text)].join("\n");
}
