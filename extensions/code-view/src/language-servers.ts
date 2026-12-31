// Which language server knows a file, and what its answers mean.
export type LanguageServer = {
  /** Each is a program with its arguments. The first one found is used. */
  readonly programs: readonly (readonly [program: string, ...args: string[]])[];
  readonly install: string;
  readonly options?: unknown;
};

const SERVERS = {
  typescript: {
    programs: [
      ["typescript-language-server", "--stdio"],
      ["vtsls", "--stdio"],
      ["tsgo", "--lsp", "--stdio"],
    ],
    install: "npm install --save-dev typescript-language-server typescript",
    // Otherwise a second server answers from one file alone while the project loads.
    options: { tsserver: { useSyntaxServer: "never" } },
  },
  python: {
    programs: [
      ["ty", "server"],
      ["basedpyright-langserver", "--stdio"],
      ["pyright-langserver", "--stdio"],
    ],
    install: "npm install --global pyright",
  },
  go: { programs: [["gopls"]], install: "go install golang.org/x/tools/gopls@latest" },
  rust: { programs: [["rust-analyzer"]], install: "rustup component add rust-analyzer" },
} satisfies Record<string, LanguageServer>;

/** By extension: the server, and the name of the language in the protocol. */
const LANGUAGES: Readonly<Record<string, readonly [keyof typeof SERVERS, string]>> = {
  ts: ["typescript", "typescript"],
  mts: ["typescript", "typescript"],
  cts: ["typescript", "typescript"],
  tsx: ["typescript", "typescriptreact"],
  js: ["typescript", "javascript"],
  mjs: ["typescript", "javascript"],
  cjs: ["typescript", "javascript"],
  jsx: ["typescript", "javascriptreact"],
  py: ["python", "python"],
  pyi: ["python", "python"],
  go: ["go", "go"],
  rs: ["rust", "rust"],
};

export type Language = { readonly id: string; readonly server: LanguageServer; readonly serverName: string };

export function languageOf(path: string): Language | undefined {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  const [serverName, id] = (Object.hasOwn(LANGUAGES, extension) && LANGUAGES[extension]) || [];
  return serverName && id ? { id, serverName, server: SERVERS[serverName] } : undefined;
}

type Marked = string | { readonly value: string; readonly language?: string };

/** What a hover says, as Markdown. */
export function hoverText(answer: unknown): string {
  const contents = (answer as { contents?: Marked | readonly Marked[] } | null)?.contents;
  if (contents === undefined) return "";
  return (Array.isArray(contents) ? contents : [contents])
    .map((each: Marked) => (typeof each === "string" ? each : each.language ? `\`\`\`${each.language}\n${each.value}\n\`\`\`` : each.value))
    .join("\n\n")
    .trim();
}

type Start = { readonly start: { readonly line: number } };
type Target = { readonly uri: string; readonly range: Start } | { readonly targetUri: string; readonly targetSelectionRange: Start };

/** Where a definition or the references are: each line once, from 1. */
export function placesIn(answer: unknown): { readonly uri: string; readonly line: number }[] {
  const targets = (Array.isArray(answer) ? answer : answer ? [answer] : []) as readonly Target[];
  const places = targets.map((target) =>
    "uri" in target ? { uri: target.uri, line: target.range.start.line + 1 } : { uri: target.targetUri, line: target.targetSelectionRange.start.line + 1 },
  );
  return [...new Map(places.map((place) => [`${place.uri}:${place.line}`, place])).values()];
}
