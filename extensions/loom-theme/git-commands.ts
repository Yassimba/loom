// Which commits and pushes a shell command makes. Agents nearly always run git with `-q`, so its output says nothing.

export type GitCommand = { readonly kind: "commit" | "push"; readonly subject: string };

const HERE_DOC = /<<-?\s*(['"]?)(\w+)\1([^\n]*)\n([\s\S]*?)\n\s*\2(?=\n|$|["')])/g;
/** Stands for the text of a here-document: it can hold commands that never run. Its first line follows. */
const TEXT = "\u0001";
const GIT =
  /(?:^|[\n;&|(]|\b(?:then|do|rtk)\s)\s*(?:\w+=\S*\s+)*(?:rtk\s+)?git((?:\s+-[cC]\s+\S+|\s+--?[\w-]+(?:=\S+)?)*)\s+(commit|push)(?=[\s;&|)]|$)([^\n;&|]*)/g;
const MESSAGE = /^[^"'\n;&|]*?\s-\w*m\s*(["'])((?:\\.|[^\n\\])+?)(?:\1|\n|$)/;

export function gitCommands(command: string): readonly GitCommand[] {
  const lines = command.replace(HERE_DOC, (_all, _quote, _end, rest: string, text: string) => `${rest} ${TEXT}${text.trim().split("\n")[0]}\n`);
  return [...lines.matchAll(GIT)].flatMap((found): GitCommand[] => {
    const [all, options = "", kind, rest = ""] = found;
    if (/\s(?:--dry-run|--help|--abort)\b/.test(rest)) return [];
    if (kind === "push") return [{ kind, subject: "" }];
    // These are for a repository made only to try something: a name on the command line, or a message without quotes.
    if (/user\.(?:name|email)=/.test(options) || /^\s+-\w*m\s*[^\s"'$]/.test(rest)) return [];
    // The commit that these change has a mark.
    if (/\s--(?:amend|fixup|squash)\b/.test(rest)) return [];
    const after = lines.slice(found.index + all.length - rest.length);
    const message = MESSAGE.exec(after)?.[2];
    const file = /\s-\w*F\s*(\/\S+)/.exec(rest)?.[1];
    const written = file
      ? lines
          .slice(0, found.index)
          .split("\n")
          .findLast((line) => line.includes(`> ${file} `) && line.includes(TEXT))
      : after.split("\n")[0];
    const subject = message !== undefined && !/^["$]/.test(message) ? message : (written?.split(TEXT)[1] ?? "");
    return [{ kind: "commit", subject: subject.replace(/\\(["`$\\])/g, "$1").trim() }];
  });
}
