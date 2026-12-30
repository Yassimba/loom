// What language servers are told, and when they start and stop. The server here is a function.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import type { MachineProcessStarter } from "@earendil-works/pi-roam/v1/worker/environments";
import { LanguageServers } from "../lsp.ts";
import { JsonRpc } from "../src/json-rpc.ts";

type Said = { readonly method: string; readonly params: { textDocument?: { uri: string; text?: string }; contentChanges?: [{ text: string }] } };

function machine({ hasServer = true, canRun = true } = {}) {
  const files = new Map([
    ["/app/a.ts", "a1"],
    ["/app/b.ts", "b1"],
  ]);
  const said: Said[] = [];
  const exits: (() => void)[] = [];
  const state = { hasServer, canRun };
  const env = {
    cwd: "/app",
    exec: async (_script: string, { onOutput }: { onOutput: (text: string) => void }) => {
      onOutput(`/bin\n${state.hasServer ? "/bin/typescript-language-server\n" : ""}`);
      return { ok: true };
    },
    readTextFile: async (path: string) => {
      const value = files.get(path);
      return value === undefined ? { ok: false, error: new Error("gone") } : { ok: true, value };
    },
  } as unknown as ExecutionEnv;
  const starter = {
    start: async (_env: ExecutionEnv, { onStdout }: { onStdout: (bytes: Uint8Array) => void }) => {
      const exited = new Promise<void>((resolve) => exits.push(resolve));
      if (!state.canRun) setImmediate(() => exits.at(-1)?.());
      // The other end of the same protocol.
      const server = new JsonRpc(
        (text) => state.canRun && onStdout(Buffer.from(text)),
        (method) => (method === "textDocument/hover" ? { contents: "A type" } : []),
      );
      return {
        write: (text: string) => {
          said.push(JSON.parse(text.slice(text.indexOf("{"))));
          server.receive(Buffer.from(text));
        },
        close: () => exits.at(-1)?.(),
        exited,
      };
    },
  } as unknown as MachineProcessStarter;
  const servers = new LanguageServers(() => starter);
  const look = (path: string) => servers.look({ env, project: "app", path, line: 0, column: 0, want: "type" }, ctx);
  return { files, said, exits, state, servers, look };
}

describe("language servers", () => {
  it("are told of every change to a file they saw", async () => {
    const { files, said, look, servers } = machine();
    assert.deepEqual(await look("/app/a.ts"), { kind: "type", text: "A type" });
    await look("/app/b.ts");
    files.set("/app/a.ts", "a2");
    await look("/app/b.ts");
    files.delete("/app/a.ts");
    await look("/app/b.ts");
    const told = said.filter(({ method }) => method.startsWith("textDocument/did"));
    assert.deepEqual(
      told.map(({ method, params }) => [
        method.slice("textDocument/did".length),
        params.textDocument?.uri,
        params.textDocument?.text ?? params.contentChanges?.[0].text,
      ]),
      [
        ["Open", "file:///app/a.ts", "a1"],
        ["Open", "file:///app/b.ts", "b1"],
        ["Change", "file:///app/a.ts", "a2"],
        ["Close", "file:///app/a.ts", undefined],
      ],
    );
    await servers.close();
  });

  it("start once, and again after they stopped", async () => {
    const { exits, look, servers } = machine();
    await Promise.all([look("/app/a.ts"), look("/app/b.ts")]);
    assert.equal(exits.length, 1);
    await servers.close();
    await look("/app/a.ts");
    assert.equal(exits.length, 2);
    await servers.close();
  });

  it("are looked for again when there was none, or it could not run", async () => {
    const { state, look, servers } = machine({ hasServer: false, canRun: false });
    assert.equal((await look("/app/a.ts")).kind, "noServer");
    state.hasServer = true;
    assert.equal((await look("/app/a.ts")).kind, "noServer");
    state.canRun = true;
    assert.equal((await look("/app/a.ts")).kind, "type");
    await servers.close();
  });
});
