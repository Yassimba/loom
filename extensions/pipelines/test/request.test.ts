import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createProxy } from "node:http";
import { createServer } from "node:https";
import { type AddressInfo, connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { canRead, siteRequest } from "../src/request.ts";

const LOGS = "logs.example.com";
const HOSTS = ["api.github.com", "gitlab.example.com", LOGS];
const folder = mkdtempSync(join(tmpdir(), "pipelines-request-"));
const seen: { host?: string; token?: string }[] = [];
let proxy: { HTTPS_PROXY: string };

const sites = async () => {
  const [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")];
  const about = ["-subj", "/CN=example.com", "-addext", `subjectAltName=${HOSTS.map((name) => `DNS:${name}`)}`, "-days", "2"];
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, ...about], { stdio: "ignore" });
  setDefaultCACertificates([...getCACertificates(), readFileSync(cert, "utf8")]);
  return createServer({ key: readFileSync(key), cert: readFileSync(cert) }, ({ headers: { host, authorization }, url }, response) => {
    seen.push({ host, token: authorization });
    if (host === LOGS) response.end("the log");
    else if (url === "/log") response.writeHead(302, { location: `https://${LOGS}/7` }).end();
    else if (host === "api.github.com")
      response.writeHead(200, { "x-oauth-scopes": authorization === "Bearer narrow" ? "gist, read:org" : "repo, workflow" }).end("{}");
    else response.end(JSON.stringify({ scopes: authorization === "Bearer narrow" ? ["read_user"] : ["api"] }));
  });
};

before(async () => {
  const site = await sites();
  const tunnel = createProxy().on("connect", (_request, socket) => {
    const through = connect((site.address() as AddressInfo).port, "127.0.0.1", () => {
      socket.write("HTTP/1.1 200 OK\r\n\r\n");
      through.pipe(socket).pipe(through);
    });
    for (const end of [through, socket]) end.on("error", () => {});
  });
  for (const server of [site, tunnel]) {
    server.unref();
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  }
  proxy = { HTTPS_PROXY: `http://127.0.0.1:${(tunnel.address() as AddressInfo).port}` };
});
after(() => rmSync(folder, { recursive: true, force: true }));

it("gives the token to its own site, never to the server that has the log", async () => {
  const ask = siteRequest(
    "github.com",
    () => "secret",
    async () => proxy,
  );
  assert.equal(await ask("log"), "the log");
  assert.deepEqual(seen, [
    { host: "api.github.com", token: "Bearer secret" },
    { host: LOGS, token: undefined },
  ]);
});

it("knows a token that may read too little", async () => {
  for (const host of ["github.com", "gitlab.example.com"])
    assert.deepEqual([await canRead(host, "wide", proxy), await canRead(host, "narrow", proxy)], [true, false], host);
});
