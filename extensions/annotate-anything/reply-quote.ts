const EXCERPT_MAX = 300;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** The message that a reply is about, as the quote above that reply. Pi shows a line that starts with `>` as a quote. */
export function quoteOf(author: string, text: string): string {
  const letters = [...oneLine(text)];
  const excerpt = letters.length <= EXCERPT_MAX ? letters.join("") : `${letters.slice(0, EXCERPT_MAX).join("").trimEnd()}…`;
  return `> ${oneLine(author)}: ${excerpt}\n\n`;
}
