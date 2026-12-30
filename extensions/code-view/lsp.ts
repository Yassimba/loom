// Runs the language servers that a project already has, one per project and language, where the agent works.
import { PassThrough, Writable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import type { MachineProcess, MachineProcessStarter } from "@earendil-works/pi-roam/v1/worker/environments";
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from "vscode-jsonrpc/node";
import type { Looked, Place, Want } from "./own.ts";
import { hoverText, type Language, languageOf, placesIn } from "./src/language-servers.ts";

const START_MS = 45_000;
const ANSWER_MS = 30_000;
/** A server holds a lot of memory, so it goes when nobody asks for a while. */
const IDLE_MS = 10 * 60_000;
const PLACES_MAX = 100;
const NO_CONFIGURATION = null;

type Running = {
  /** Fails when the server stops or takes longer than `ms`. */
  readonly request: (method: string, params: unknown, ms: number) => Promise<unknown>;
  readonly notify: (method: string, params: unknown) => void;
  readonly process: MachineProcess;
  /** Takes it off the list, so that the next question starts a new one. */
  readonly forget: () => void;
  readonly open: Map<string, { version: number; text: string; languageId: string }>;
  idle?: NodeJS.Timeout;
};
type Question = {
  /** The environment in the root of the repository. */
  readonly env: ExecutionEnv;
  /** Unlike that of any other machine and folder. */
  readonly project: string;
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly want: Want;
};
const METHODS = { type: "textDocument/hover", definition: "textDocument/definition", references: "textDocument/references" } as const;

export class LanguageServers {
  /** `undefined`: the project has none. */
  readonly #running = new Map<string, Promise<Running | undefined>>();
  readonly #processes: () => MachineProcessStarter;

  constructor(processes: () => MachineProcessStarter) {
    this.#processes = processes;
  }

  async look({ env, project, path, line, column, want }: Question, context: Context): Promise<Looked> {
    const language = languageOf(path);
    if (!language) return { kind: "noLanguage" };
    const key = `${language.serverName} ${project}`;
    const running = await (this.#running.get(key) ?? this.#startAs(key, env, language));
    if (!running) return { kind: "noServer", install: language.server.install };
    clearTimeout(running.idle);
    running.idle = setTimeout(() => stop(running), IDLE_MS);
    const text = await readText(env, path, context);
    const uri = String(pathToFileURL(path));
    show(running, uri, language.id, text);
    await refresh(running, env, uri, context);
    const answer = await running.request(
      METHODS[want],
      { textDocument: { uri }, position: { line, character: column }, ...(want === "references" && { context: { includeDeclaration: false } }) },
      ANSWER_MS,
    );
    if (want === "type") return { kind: "type", text: hoverText(answer) };
    return { kind: "places", places: await withText(env, placesIn(answer).slice(0, PLACES_MAX), context) };
  }

  async close(): Promise<void> {
    for (const starting of [...this.#running.values()]) {
      const running = await starting.catch(() => undefined);
      if (running) stop(running);
    }
  }

  #startAs(key: string, env: ExecutionEnv, language: Language): Promise<Running | undefined> {
    // The end of an old server can come after the start of a new one, which must stay.
    const forget = () => {
      if (this.#running.get(key) === starting) this.#running.delete(key);
    };
    const starting = this.#start(env, language, forget);
    this.#running.set(key, starting);
    // Without a server it is tried again the next time: it may be there then.
    starting.then((running) => running ?? forget(), forget);
    return starting;
  }

  async #start(env: ExecutionEnv, { server }: Language, forget: () => void): Promise<Running | undefined> {
    // Whoever asked first may leave, but the next question needs the server too.
    const context = BACKGROUND_CONTEXT;
    const found = await findProgram(env, server.programs, context);
    if (!found) return undefined;
    let errors = "";
    let isGone = false;
    const decoder = new TextDecoder();
    const output = new PassThrough();
    const process = await this.#processes().start(
      env,
      {
        argv: found.argv,
        env: { PATH: found.searched },
        onStdout: (bytes) => void output.write(bytes),
        onStderr: (bytes) => {
          errors = (errors + decoder.decode(bytes, { stream: true })).slice(-500);
        },
      },
      context,
    );
    const input = new Writable({
      write: (chunk, _encoding, done) => {
        process.write(String(chunk));
        done();
      },
    });
    const rpc = createMessageConnection(new StreamMessageReader(output), new StreamMessageWriter(input));
    rpc.onRequest("workspace/configuration", ({ items = [] }: { items?: unknown[] }) => items.map(() => NO_CONFIGURATION));
    rpc.onRequest(() => null);
    rpc.listen();
    const gone = () => {
      isGone = true;
      forget();
      throw new Error(`${found.argv[0]} stopped. ${errors.trim()}`);
    };
    const stopped = process.exited.then(gone, gone);
    // Only now, so that whoever waits for an answer hears why there is none.
    stopped.catch(() => rpc.dispose());
    const notify = (method: string, params: unknown) => void rpc.sendNotification(method, params).catch(() => undefined);
    const request = (method: string, params: unknown, ms: number) => {
      const late = sleep(ms, undefined, { ref: false }).then(() => {
        throw new Error(`${found.argv[0]} did not answer in time.`);
      });
      return Promise.race([stopped, rpc.sendRequest(method, params), late]);
    };
    const uri = String(pathToFileURL(env.cwd));
    try {
      await request(
        "initialize",
        {
          processId: null,
          rootUri: uri,
          initializationOptions: server.options,
          workspaceFolders: [{ uri, name: "project" }],
          capabilities: { textDocument: { hover: { contentFormat: ["markdown", "plaintext"] }, definition: { linkSupport: true }, references: {} } },
        },
        START_MS,
      );
    } catch (error) {
      // It is there but can't run, such as the stand-in that rustup puts in place of a missing program.
      if (isGone) return undefined;
      process.close();
      throw error;
    }
    notify("initialized", {});
    return { request, notify, process, forget, open: new Map() };
  }
}

function stop({ process, idle, forget }: Running): void {
  clearTimeout(idle);
  forget();
  process.close();
}

/** The program and where it was searched: in the project first, then as a terminal would. */
async function findProgram(env: ExecutionEnv, programs: readonly (readonly [string, ...string[]])[], context: Context) {
  // shortcut: looks only in the root of the repository. Look above the file too when packages have programs of their own.
  const script = `PATH="$PWD/node_modules/.bin:$PWD/.venv/bin:$PATH"; printf '%s\\n' "$PATH"; for each in ${programs.map(([program]) => program).join(" ")}; do command -v "$each" && break; done; true`;
  let output = "";
  const ran = await env.exec(script, { onOutput: (chunk) => (output += chunk) }, context);
  if (!ran.ok) throw ran.error;
  const [searched = "", file = ""] = output.split("\n");
  const program = programs.find(([name]) => file.endsWith(`/${name}`));
  return program && { searched, argv: [file, ...program.slice(1)] };
}

/** Gives the server the text that is on disk now. */
function show({ notify, open }: Running, uri: string, languageId: string, text: string): void {
  const before = open.get(uri);
  if (before?.text === text) return;
  const version = (before?.version ?? 0) + 1;
  open.set(uri, { version, text, languageId });
  if (before) notify("textDocument/didChange", { textDocument: { uri, version }, contentChanges: [{ text }] });
  else notify("textDocument/didOpen", { textDocument: { uri, languageId, version, text } });
}

/** The agent can have changed the files that the server saw before: it trusts what it was given, not the disk. */
async function refresh(running: Running, env: ExecutionEnv, shown: string, context: Context): Promise<void> {
  const others = [...running.open].filter(([uri]) => uri !== shown);
  await Promise.all(
    others.map(async ([uri, { languageId }]) => {
      const read = await env.readTextFile(fileURLToPath(uri), context);
      if (read.ok) return show(running, uri, languageId, read.value);
      running.open.delete(uri);
      running.notify("textDocument/didClose", { textDocument: { uri } });
    }),
  );
}

async function readText(env: ExecutionEnv, path: string, context: Context): Promise<string> {
  const read = await env.readTextFile(path, context);
  if (!read.ok) throw read.error;
  return read.value;
}

async function withText(env: ExecutionEnv, places: readonly { uri: string; line: number }[], context: Context): Promise<Place[]> {
  const files = new Map<string, Promise<string[]>>();
  const linesOf = (path: string) => {
    const lines =
      files.get(path) ??
      readText(env, path, context).then(
        (text) => text.split("\n"),
        () => [],
      );
    files.set(path, lines);
    return lines;
  };
  return Promise.all(
    places
      .filter(({ uri }) => uri.startsWith("file:"))
      .map(async ({ uri, line }) => {
        const path = fileURLToPath(uri);
        return { path, line, text: ((await linesOf(path))[line - 1] ?? "").trim().slice(0, 200) };
      }),
  );
}
