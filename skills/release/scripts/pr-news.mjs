#!/usr/bin/env node
// Prints one line for each thing on a pull or merge request that needs work: node pr-news.mjs <url>
// A line stays the same for as long as its thing does, so whoever compares two runs sees only what is new.
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Hidden in the agent's own replies: they go out under the person's account, so the author can't tell them apart. */
const OWN = "<!-- agent -->";

const QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      state mergeable headRefOid baseRefName
      comments(last: 100) { nodes { body url author { login } } }
      reviews(last: 100) { nodes { state body url author { login } } }
      reviewThreads(last: 100) { nodes { isResolved path line comments(last: 1) { nodes { body url author { login } } } } }
    }
  }
}`;

/** `request` is the answer to QUERY, `checks` that of `gh pr checks`. */
export function githubNews(request, checks) {
  if (request.state !== "OPEN") return [request.state.toLowerCase()];
  const conflict = request.mergeable === "CONFLICTING";
  const failed = checks.filter(({ bucket }) => bucket === "fail" || bucket === "cancel");
  const by = ({ author, url }) => `${author?.login ?? "ghost"}: ${url}`;
  const others = ({ body }) => !body.includes(OWN);
  return [
    ...(conflict ? [conflictLine(request.baseRefName, request.headRefOid)] : []),
    ...failed.map(({ name, link }) => `failed check "${name}": ${link}`),
    ...request.reviews.nodes
      .filter((review) => others(review) && (review.body !== "" || ["APPROVED", "CHANGES_REQUESTED"].includes(review.state)))
      .map((review) => `review, ${review.state.toLowerCase().replace("_", " ")}, by ${by(review)}`),
    ...request.reviewThreads.nodes
      .filter(({ isResolved, comments }) => !isResolved && comments.nodes.some(others))
      .map(({ path, line, comments }) => `open thread on ${path}${line ? `:${line}` : ""}, last by ${by(comments.nodes[0])}`),
    ...request.comments.nodes.filter(others).map((comment) => `comment by ${by(comment)}`),
    ...(!conflict && failed.length === 0 && checks.length > 0 && checks.every(({ bucket }) => bucket !== "pending") ? [greenLine(request.headRefOid)] : []),
  ];
}

/** `request` and `discussions` are the answers of GitLab's REST API. */
export function gitlabNews(request, discussions) {
  if (request.state !== "opened") return [request.state];
  const pipeline = request.head_pipeline;
  const failed = ["failed", "canceled"].includes(pipeline?.status);
  return [
    ...(request.has_conflicts ? [conflictLine(request.target_branch, request.sha)] : []),
    ...(failed ? [`failed pipeline: ${pipeline.web_url}`] : []),
    ...discussions.flatMap(({ notes }) => {
      const last = notes.filter(({ system }) => !system).at(-1);
      if (!last || last.body.includes(OWN) || (last.resolvable && last.resolved)) return [];
      const { new_path, old_path, new_line, old_line } = last.position ?? {};
      const line = new_line ?? old_line;
      const place = last.position ? ` on ${new_path ?? old_path}${line ? `:${line}` : ""}` : "";
      return [`open thread${place}, last by ${last.author.username}: ${request.web_url}#note_${last.id}`];
    }),
    ...(!request.has_conflicts && pipeline?.status === "success" ? [greenLine(request.sha)] : []),
  ];
}

const conflictLine = (base, commit) => `conflict with ${base} at ${commit.slice(0, 8)}`;
const greenLine = (commit) => `all checks pass at ${commit.slice(0, 8)}`;

const run = (command, args) => execFileSync(command, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });

/** GitHub and GitLab work out conflicts only once asked. Until they have, a known conflict would seem gone. */
function settled(read, unsure) {
  for (let tries = 0; tries < 5; tries++) {
    const request = read();
    if (!unsure(request)) return request;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
  }
  throw new Error("the server has not worked out yet whether the request has conflicts");
}

function readChecks(url) {
  try {
    return JSON.parse(run("gh", ["pr", "checks", url, "--json", "name,bucket,link"]));
  } catch (error) {
    if (/no checks reported/.test(error.stderr ?? "")) return [];
    throw error;
  }
}

function news(url) {
  const { hostname, pathname } = new URL(url);
  const github = pathname.match(/^\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
  if (github) {
    const [, owner, repo, number] = github;
    const args = ["api", "graphql", "--hostname", hostname, "-f", `query=${QUERY}`, "-f", `owner=${owner}`, "-f", `repo=${repo}`, "-F", `number=${number}`];
    const request = settled(
      () => JSON.parse(run("gh", args)).data.repository.pullRequest,
      ({ state, mergeable }) => state === "OPEN" && mergeable === "UNKNOWN",
    );
    return githubNews(request, request.state === "OPEN" ? readChecks(url) : []);
  }
  const gitlab = pathname.match(/^\/(.+)\/-\/merge_requests\/(\d+)/);
  if (!gitlab) throw new Error(`not the address of a pull or merge request: ${url}`);
  const path = `projects/${encodeURIComponent(gitlab[1])}/merge_requests/${gitlab[2]}`;
  const read = (what) => JSON.parse(run("glab", ["api", "--hostname", hostname, what]));
  const request = settled(
    () => read(path),
    ({ state, detailed_merge_status }) => state === "opened" && ["unchecked", "checking", "preparing"].includes(detailed_merge_status),
  );
  const discussions = [];
  for (let page = 1; request.state === "opened"; page++) {
    const found = read(`${path}/discussions?per_page=100&page=${page}`);
    discussions.push(...found);
    if (found.length < 100) break;
  }
  return gitlabNews(request, discussions);
}

// Skills are often installed as a symlink, which only one of the two paths follows.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(news(process.argv[2] ?? "").join("\n"));
  } catch (error) {
    console.error((error.stderr || error.message).trim());
    process.exit(2);
  }
}
