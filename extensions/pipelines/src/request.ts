import type { IncomingHttpHeaders } from "node:http";
import { Agent, request } from "node:https";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

const TIMEOUT_MS = 30_000;
const MAX_BYTES = 32 * 1024 * 1024;
const REDIRECTS = 3;
const unpack = promisify(gunzip);

export class SiteError extends Error {
  readonly why: "signedOut" | "refused" | "unreachable";

  constructor(why: SiteError["why"], text: string) {
    super(text);
    this.why = why;
  }
}

type Sent = { readonly method?: "GET" | "POST" | "PUT"; readonly body?: Record<string, unknown> };
export type AskSite = (path: string, sent?: Sent) => Promise<string>;
export type ProxyVariables = Readonly<Record<string, string>>;

export const isGitHub = (host: string) => host === "github.com" || host.startsWith("github.");

export function addressOf(host: string, path: string): string {
  if (host === "github.com") return `https://api.github.com/${path}`;
  const version = isGitHub(host) ? "v3" : "v4";
  return `https://${host}/api/${path === "graphql" ? path : `${version}/${path}`}`;
}

function messageIn(text: string): string | undefined {
  try {
    const { message, error, errors } = JSON.parse(text) ?? {};
    const said = message ?? error ?? errors?.[0]?.message ?? "";
    return typeof said === "string" ? said : JSON.stringify(said);
  } catch {
    return undefined;
  }
}

export function errorOfAnswer(status: number, text: string): SiteError {
  const said = messageIn(text);
  if (status === 401) return new SiteError("signedOut", said ?? "");
  // The site itself answers in JSON. Anything else comes from something in between, such as a VPN gateway.
  if (said === undefined || status === 429 || status >= 500 || /rate limit/i.test(said)) return new SiteError("unreachable", said || `HTTP ${status}`);
  return new SiteError("refused", said.slice(0, 300));
}

let agent: { readonly key: string; readonly it: Agent } | undefined;
function agentFor(proxy: ProxyVariables): Agent {
  const key = JSON.stringify(proxy);
  if (agent?.key !== key) agent = { key, it: new Agent({ keepAlive: true, proxyEnv: proxy }) };
  return agent.it;
}

type Answer = { readonly status: number; readonly headers: IncomingHttpHeaders; readonly text: string };

function send(address: string, { method = "GET", body }: Sent, token: string | undefined, proxy: ProxyVariables): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const gone = (error: Error) => reject(new SiteError("unreachable", error.message));
    try {
      const sent = body && JSON.stringify(body);
      const headers = {
        "user-agent": "loom-pipelines",
        "accept-encoding": "gzip",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(sent ? { "content-type": "application/json" } : {}),
      };
      const asked = request(address, { agent: agentFor(proxy), method, headers, signal: AbortSignal.timeout(TIMEOUT_MS) }, async (answer) => {
        try {
          const parts: Buffer[] = [];
          let size = 0;
          for await (const part of answer as AsyncIterable<Buffer>) {
            size += part.length;
            if (size > MAX_BYTES) throw new Error("the answer is too large");
            parts.push(part);
          }
          const raw = Buffer.concat(parts);
          const bytes = answer.headers["content-encoding"] === "gzip" && size > 0 ? await unpack(raw, { maxOutputLength: MAX_BYTES }) : raw;
          resolve({ status: answer.statusCode ?? 0, headers: answer.headers, text: bytes.toString("utf8") });
        } catch (error) {
          gone(error as Error);
        }
      });
      asked.on("error", gone);
      asked.end(sent);
    } catch (error) {
      gone(error as Error);
    }
  });
}

async function ask(host: string, path: string, sent: Sent, token: string, proxy: ProxyVariables): Promise<Answer> {
  let address = new URL(addressOf(host, path));
  const { origin } = address;
  for (let left = REDIRECTS; ; left--) {
    // GitHub redirects logs to another server. Never send the token there.
    const answer = await send(address.href, sent, address.origin === origin ? token : undefined, proxy);
    if (answer.status >= 200 && answer.status < 300) return answer;
    const { location } = answer.headers;
    const moved = answer.status >= 300 && answer.status < 400 && location !== undefined && (sent.method ?? "GET") === "GET";
    if (!moved || left === 0) throw errorOfAnswer(answer.status, answer.text);
    address = new URL(location, address);
    if (address.protocol !== "https:") throw new SiteError("unreachable", "the site redirects to an address without https");
  }
}

export function siteRequest(host: string, token: () => string | undefined, proxy: () => Promise<ProxyVariables>): AskSite {
  return async (path, sent = {}) => {
    const secret = token();
    if (!secret) throw new SiteError("signedOut", `no token for ${host}`);
    return (await ask(host, path, sent, secret, await proxy())).text;
  };
}

export async function canRead(host: string, token: string, proxy: ProxyVariables): Promise<boolean> {
  if (isGitHub(host)) {
    const scopes = (await ask(host, "user", {}, token, proxy)).headers["x-oauth-scopes"];
    // Only classic tokens list their permissions. Accept the others.
    return scopes === undefined || /\b(public_)?repo\b/.test(String(scopes));
  }
  const { scopes = [] } = JSON.parse((await ask(host, "personal_access_tokens/self", {}, token, proxy)).text) as { scopes?: string[] };
  return scopes.includes("api") || scopes.includes("read_api");
}
