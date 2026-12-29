// A server for webhook calls only, on a port of its own. It can be on the internet while Pi itself is not.
import { createServer, type Server } from "node:http";

/** A larger one would not fit the environment of a check on Linux. */
export const BODY_MAX = 100_000;
export type Answer = { readonly status: number; readonly answer: string };
export type Call = { readonly hook: string; readonly body: string; readonly header: (name: string) => string | undefined };

const PATH = /^\/hook\/([\w-]{32})\/?(?:\?.*)?$/;

export function webhookServer(take: (call: Call) => Promise<Answer>): Server {
  const server = createServer(async (request, response) => {
    const say = ({ status, answer }: Answer) => {
      response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify({ answer }));
    };
    try {
      const hook = PATH.exec(request.url ?? "")?.[1];
      if (request.method !== "POST" || hook === undefined) return say({ status: 404, answer: "unknown" });
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of request as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size <= BODY_MAX) chunks.push(chunk);
        // Read a little past the limit so the caller gets its answer; far past it, hang up.
        else if (size > 20 * BODY_MAX) return void request.destroy();
      }
      if (size > BODY_MAX) return say({ status: 413, answer: "too large" });
      const header = (name: string) => {
        const value = request.headers[name];
        return Array.isArray(value) ? value[0] : value;
      };
      say(await take({ hook, body: Buffer.concat(chunks).toString("utf8"), header }));
    } catch {
      if (!response.headersSent) say({ status: 500, answer: "failed" });
    }
  });
  server.requestTimeout = 15_000;
  return server;
}

/** Listens on `port` of this computer alone, or on a free one for 0; the port. */
export function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      const address = server.address();
      resolve(typeof address === "object" && address !== null ? address.port : port);
    });
  });
}
