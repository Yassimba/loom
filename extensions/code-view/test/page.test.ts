// The cards and the pane in a real Pi Roam, over a real git repository.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, sessionOf, ThingsList, type TypedPath, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  callAnswer,
  DESKTOP,
  ids,
  type OpenedPage,
  openPage,
  owner,
  PHONE,
  TEST_MODEL_PROVIDER,
  testModelProvider,
  within,
} from "@earendil-works/pi-roam/v1/testing";
import { DRAW_TOOL } from "../../genui/own.ts";
import { Helper } from "../own.ts";
import { CODEMIRROR } from "./codemirror.ts";

const root = resolve(import.meta.dirname, "../../..");
const node = Number(process.versions.node.split(".")[0]);

/** What the plugin and CodeMirror are built from. */
const PACKAGES = ["diff", "vscode-jsonrpc", ...CODEMIRROR];

const LOGIN = `/** Signs someone in.
 * It never says which of the two was wrong. */
export function login(name: string, password: string) {
  const person = people.get(name);
  return person?.password === password;
}
`;

/** What the test's model says to every question outside the chat, and to the first one in it. */
const SAID = 'It now compares **hashes**. {"order": [2, 1, 3, 0], "mute": [1]}';

/** Answers every hover, and finds everything on the first line. */
const LANGUAGE_SERVER = `#!/usr/bin/env node
let input = "";
const send = (message) => {
  const body = JSON.stringify({ jsonrpc: "2.0", ...message });
  process.stdout.write("Content-Length: " + Buffer.byteLength(body) + "\\r\\n\\r\\n" + body);
};
let opened;
process.stdin.on("data", (chunk) => {
  input += chunk;
  for (let end; (end = input.indexOf("\\r\\n\\r\\n")) >= 0; ) {
    const length = Number(/\\d+/.exec(input)[0]);
    if (input.length < end + 4 + length) return;
    const { id, method, params } = JSON.parse(input.slice(end + 4, end + 4 + length));
    input = input.slice(end + 4 + length);
    if (method === "textDocument/didOpen") opened = params.textDocument;
    if (id === undefined) continue;
    const { line, character } = params.position ?? {};
    const results = {
      initialize: { capabilities: {} },
      "textDocument/hover": { contents: { kind: "markdown", value: "Type of " + opened?.text.split("\\n")[line].slice(character).match(/\\w+/)[0] } },
      "textDocument/references": [{ uri: opened?.uri, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } }],
    };
    send({ id, result: results[method] ?? null });
  }
});
`;

describe("code in a chat", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const loom = mkdtempSync(join(tmpdir(), "code-view-"));
  const app = realpathSync(mkdtempSync(join(tmpdir(), "code-view-app-")));
  let page: OpenedPage;
  let session: SessionId;
  let at: ConversationKey;

  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.com", "-c", "commit.gpgsign=false", ...args], {
      cwd: app,
      encoding: "utf8",
    }).trim();
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(app, path)), { recursive: true });
    writeFileSync(join(app, path), text);
  };
  const commit = (title: string) => {
    git("add", "-A");
    git("commit", "-qm", title);
    return git("rev-parse", "--short", "HEAD");
  };
  const see = (expression: string) => page.browser.wait(expression);
  const card = (path: string, nth = 0) => `[...document.querySelectorAll('[data-code-view-card="${path}"]')][${nth}]`;
  const pane = `document.querySelector("[data-code-view-pane]")`;
  const button = (inside: string, words: string) =>
    `[...(${inside}?.querySelectorAll("button") ?? [])].find((each) => each.getAttribute("aria-label")?.startsWith(${JSON.stringify(words)}) || each.innerText.trim().startsWith(${JSON.stringify(words)}))`;
  const press = async (inside: string, words: string, shiftKey = false) => {
    await see(`!!${button(inside, words)}`);
    await page.browser.evaluate(`${button(inside, words)}.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: ${shiftKey} }))`);
  };
  const names = () => page.browser.evaluate(`[...${pane}.querySelectorAll("nav li button:first-child")].map((each) => each.title)`);
  const shot = (name: string) => (process.env.SHOTS ? page.browser.screenshot(join(process.env.SHOTS, `${name}.png`)) : undefined);
  const fit = async ({ width, height }: { width: number; height: number }, mobile: boolean) => {
    await page.browser.call("Emulation.setTouchEmulationEnabled", { enabled: mobile });
    await page.browser.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  };
  const key = async (name: string, code: string, keyCode: number, modifiers = 0) => {
    for (const type of ["keyDown", "keyUp"])
      await page.browser.call("Input.dispatchKeyEvent", {
        type,
        key: name,
        code,
        windowsVirtualKeyCode: keyCode,
        modifiers,
        ...(name === "Enter" && type === "keyDown" && { text: "\r" }),
      });
  };
  const goToFile = () => key("o", "KeyO", 79, process.platform === "darwin" ? 4 : 2);
  const explanation = `${pane}?.querySelector("[data-code-view-explanation]")`;
  const writing = `${pane}?.querySelector("[data-code-view-write]")`;
  const thread = `${pane}?.querySelector("[data-code-view-thread]")`;
  const placeOfNumber = (line: number) =>
    page.browser.evaluate<{ x: number; y: number }>(`(() => {
      const { x, y, width, height } = [...${pane}.querySelectorAll('[data-row]:not([data-change="remove"]) button')].find((each) => each.innerText.trim().startsWith("${line}")).getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    })()`);
  const look = `document.querySelector("[data-code-view-look]")`;
  const editor = `${pane}?.querySelector("[data-code-view-editor]")?.shadowRoot`;
  /** Where a word of a changed line is on the screen. */
  const placeOfWord = (word: string) =>
    page.browser.evaluate<{ x: number; y: number }>(`(() => {
      const code = [...${pane}.querySelectorAll('[data-change="add"] code')].find((each) => each.textContent.includes(${JSON.stringify(word)}));
      code.scrollIntoView({ block: "center" });
      const texts = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
      for (let text = texts.nextNode(); text; text = texts.nextNode()) {
        const at = text.textContent.indexOf(${JSON.stringify(word)});
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(text, at);
        range.setEnd(text, at + 1);
        const { x, y, width, height } = range.getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2 };
      }
    })()`);
  const click = async (at: { x: number; y: number }) => {
    for (const type of ["mousePressed", "mouseReleased"]) await page.browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  };

  before(
    async () => {
      for (const path of ["extensions/code-view", "extensions/genui", "extensions/whiteboard/use-dark.ts", ...PACKAGES.map((name) => `node_modules/${name}`)])
        cpSync(join(root, path), join(loom, path), { recursive: true });
      writeFileSync(
        join(loom, "package.json"),
        JSON.stringify({ type: "module", workspaces: ["extensions/code-view"], chord: { plugins: ["extensions/code-view", "extensions/genui"] } }),
      );
      git("init", "-q", "-b", "main");
      put("src/login.ts", LOGIN);
      put("src/people.ts", `export const people = new Map<string, { password: string }>();\n`);
      put("README.md", "# App\n");
      const start = commit("Start");
      git("checkout", "-qb", "safe-login");
      put("src/people.ts", `export const people = new Map<string, { hash: string }>();\n`);
      put("test/login.test.ts", `it("signs in", () => {});\n`.repeat(30));
      const people = commit("Keep hashes, never passwords");
      put("src/login.ts", LOGIN.replace("  return person?.password === password;", "  if (!person) return false;\n  return verify(password, person.hash);"));
      for (let n = 0; n < 120; n++) put(`gen/${n}.ts`, `export const n = ${n};\n`);
      put("package-lock.json", "{}\n".repeat(200));
      put(".git/info/exclude", "node_modules\noutside.ts\n");
      put("node_modules/.bin/typescript-language-server", LANGUAGE_SERVER);
      chmodSync(join(app, "node_modules/.bin/typescript-language-server"), 0o755);
      symlinkSync(join(loom, "package.json"), join(app, "outside.ts"));

      page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
      session = await page.server.host.root(async (ctx) => {
        const things = await ctx.get(Things, {});
        const by = { kind: "person", person: page.as.person } as const;
        const project = await makeWorkspace(
          things,
          Project,
          { workspace: await things.pi({}, ctx), name: "App", input: { folder: app as TypedPath }, by },
          ctx,
        );
        const script = [
          SAID,
          callAnswer(DRAW_TOOL, { parts: ["FileView", "Diff"] }),
          callAnswer(DRAW_TOOL, {
            card: `root = Col([Title("Sign in"), FileView("src/login.ts", 3, 7), Diff("src/login.ts"), Diff("src/people.ts"), Diff("src/people.ts", "${people}"), Diff("README.md"), Diff("README.md", "${start}"), Diff("gen/100.ts"), FileView("src/login.ts", 900), FileView("src/gone.ts")])`,
          }),
          "Here it is.",
        ];
        const provider = await testModelProvider(page.server, { workspace: project.workspace, by: page.as, script }, context);
        const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
        return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: project.workspace, name: "Login", input, by }, ctx)).workspace);
      }, context);
      await page.open(`/at/w/${session}?app=pi.coding.app`);
      const client = await page.server.client(page.as, context);
      await client.root(async (ctx) => {
        const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
        const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
        const thing = row && idOf(AgentKind, row);
        assert.ok(thing);
        const { main } = await ctx.get(AgentKind.contract, { workspace: session, thing });
        const conversation = await until(main, (each) => each !== null, within("its conversation", ctx));
        assert.ok(conversation);
        const chat = await ctx.get(AgentConversation, { session, conversation });
        for (const text of ["Hello", "How does login look?"]) await chat.submit?.({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
        at = conversation;
      }, context);
    },
    { timeout: 180_000 },
  );
  after(async () => {
    await page?.close(context);
    for (const dir of [loom, app]) rmSync(dir, { recursive: true, force: true });
  });

  it("shows the lines of a file as they are now", async () => {
    await see(`${card("src/login.ts")}?.innerText.includes("verify(password, person.hash)")`);
    const text = await page.browser.evaluate<string>(`${card("src/login.ts")}.innerText`);
    assert.match(text, /Lines 3–7/);
    assert.doesNotMatch(text, /Signs someone in/);
  });

  it("shows what is not committed, else the branch, or one commit", async () => {
    const parts = (path: string, nth: number) => page.browser.evaluate<string>(`${card(path, nth)}.innerText.replaceAll(/\\s+/g, " ")`);
    await see(`!!${card("src/people.ts", 1)}?.querySelector('[data-change="add"] code')`);
    assert.match(await parts("src/login.ts", 1), /Uncommitted changes \+2 −1.*person\?\.password.*verify/);
    assert.match(await parts("src/people.ts", 0), /Changes on this branch \+1 −1/);
    assert.match(await parts("src/people.ts", 1), /Keep hashes, never passwords/);
  });

  it("shows a commit from before the branch, by its id alone", async () => {
    await see(`${card("README.md")}?.innerText.includes("Commit ")`);
    assert.match(await page.browser.evaluate<string>(`${card("README.md")}.innerText`), /\+1\n?/);
  });

  it("says so when there is nothing to show", async () => {
    await see(`document.body.innerText.includes("No changes in README.md") && document.body.innerText.includes("src/login.ts has no line 900 any more")`);
    await see(`!!${card("src/gone.ts")}?.querySelector("p") && !${card("src/gone.ts")}.innerText.includes("Loading")`);
    await page.browser.evaluate(`${card("src/login.ts")}.scrollIntoView({ block: "start" })`);
    await shot("cards");
  });

  it("opens the diff beside the chat, with the files to read first on top", async () => {
    await press(card("src/login.ts", 1), "Open the diff");
    await see(`${pane}?.innerText.includes("verify(password, person.hash)")`);
    await shot("pane-uncommitted");
    await press(pane, "Branch");
    await see(`${pane}.innerText.includes("login.test.ts") && ${pane}.innerText.includes("people.ts")`);
    assert.deepEqual(await names(), ["src/login.ts", "src/people.ts", "test/login.test.ts", "package-lock.json"]);
    await see(`!!${button(pane, "Show 120 new files")}`);
    await press(pane, "people.ts");
    await see(`!!${button(pane, "Pick line 1")}`);
    await shot("pane-branch");
  });

  it("offers the order of the agent, and moves nothing until someone wants it", async () => {
    await see(`!!${button(pane, "Show the new reading order")}`);
    assert.deepEqual(await names(), ["src/login.ts", "src/people.ts", "test/login.test.ts", "package-lock.json"]);
    await press(pane, "Show the new reading order");
    await see(`${pane}.querySelector("nav li button").title === "src/people.ts"`);
    assert.deepEqual(await names(), ["src/people.ts", "src/login.ts", "test/login.test.ts", "package-lock.json"]);
    assert.ok(await page.browser.evaluate(`${pane}.querySelector('[title="src/login.ts"][data-muted]') !== null`));
    await shot("ordered");
    await press(pane, "Sort from A to Z");
    await see(`${pane}.querySelector("nav li button").title === "package-lock.json"`);
    await press(pane, "Sort by what to read first");
    await see(`${pane}.querySelector("nav li button").title === "src/people.ts"`);
  });

  it("explains picked lines right under them", async () => {
    await press(pane, "login.ts");
    await press(pane, "Pick line 6");
    await press(pane, "Pick line 7", true);
    await see(`${pane}.innerText.includes("Lines 6–7")`);
    await shot("picked");
    await press(writing, "Explain");
    await see(`${explanation}?.innerText.includes("It now compares hashes")`);
    await shot("explained");
    await press(explanation, "Close");
    await see(`!${explanation}`);
  });

  it("picks lines that someone drags over", async () => {
    const [from, to] = [await placeOfNumber(4), await placeOfNumber(7)];
    await page.browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...from, button: "left", clickCount: 1 });
    await page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...to, button: "left", buttons: 1 });
    await see(`${pane}.querySelectorAll("[data-picked]").length === 5 && !${writing}`);
    await page.browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...to, button: "left", clickCount: 1 });
    await see(`${writing}?.innerText.includes("Lines 4–7")`);
    await press(writing, "Close");
    await see(`!${writing} && !${pane}.querySelector("[data-picked]")`);
  });

  it("keeps a comment under its lines until all are sent to the agent", async () => {
    await press(pane, "Pick line 6");
    await see(`document.activeElement?.tagName === "TEXTAREA"`);
    await page.browser.call("Input.insertText", { text: "Why **false**?" });
    // Other lines: what is typed goes along.
    await press(pane, "Pick line 7", true);
    await see(`${writing}?.innerText.includes("Lines 6–7") && ${writing}.querySelector("textarea").value === "Why **false**?"`);
    await shot("comment");
    await press(writing, "Comment");
    await see(`!${writing} && ${thread}?.innerText.includes("Why false?") && ${thread}.innerText.includes("Not sent")`);
    await press(pane, "Pick line 3");
    await page.browser.call("Input.insertText", { text: "Drop me" });
    await press(writing, "Comment");
    await see(`!!${button(pane, "Send 2 comments")}`);
    await press(thread, "Remove");
    await see(`!!${button(pane, "Send 1 comment")}`);
    await shot("commented");
    await press(pane, "Send 1 comment");
    await see(`!${button(pane, "Send 1")} && !${thread}.innerText.includes("Not sent")`);
    await see(`document.body.innerText.includes("Why false?")`);
    await press(thread, "Reply");
    await see(`${thread}.contains(document.activeElement)`);
    await page.browser.call("Input.insertText", { text: "Never mind" });
    await press(thread, "Comment");
    await see(`${thread}.innerText.includes("Never mind") && !!${button(pane, "Send 1 comment")}`);
    await press(pane, "Send 1 comment");
    await see(`!${button(pane, "Send 1")}`);
    await press(thread, "Resolve");
    await see(`!${thread}.open && ${thread}.innerText.includes("Resolved")`);
  });

  it("shows which functions changed, and one of them", async () => {
    await press(pane, "Symbols");
    // The only one is open.
    await see(`${pane}.innerText.includes("1 changed") && ${pane}.querySelector('[aria-expanded][title^="login"]').ariaExpanded === "true"`);
    await see(`${pane}.innerText.includes("verify(password, person.hash)")`);
    await shot("symbols");
    await press(pane, "Pick line 6");
    await press(pane, "Explain");
    await see(`!!${explanation}`);
    await press(explanation, "Close");
    await press(pane, "Lines");
  });

  it("shows the old lines beside the new ones where there is room", async () => {
    await fit({ width: 2800, height: 1000 }, false);
    await press(pane, "Side by side");
    const sides = `[...${pane}.querySelectorAll('[data-row][data-change="remove"]')].map((each) => each.nextElementSibling.dataset.change).join()`;
    await see(`${sides} === "add"`);
    await press(pane, "Pick line 7");
    await see(`${writing}?.innerText.includes("Line 7")`);
    await shot("split");
    await press(writing, "Close");
    await fit(DESKTOP, false);
    await see(`!${button(pane, "Side by side")} && !!${pane}.querySelector('[data-change="remove"]')`);
    await fit({ width: 2800, height: 1000 }, false);
    await press(pane, "Lines");
    await fit(DESKTOP, false);
  });

  it("marks the words that changed in a line", async () => {
    await press(pane, "people.ts");
    await see(`[...${pane}.querySelectorAll("[data-changed]")].map((each) => each.textContent).join(" ") === "password hash"`);
    await press(pane, "login.ts");
  });

  it("shows the type of a word and where it is used", async () => {
    await see(`!!${pane}?.querySelector("[data-has-types]") && ${pane}.innerText.includes("verify(")`);
    await click(await placeOfWord("verify"));
    await see(`${look}?.innerText.includes("Type of verify")`);
    await shot("type");
    await press(look, "Go to definition");
    await see(`${look}.innerText.includes("None found")`);
    await key("Escape", "Escape", 27);
    await see(`!${look}`);
    await click(await placeOfWord("verify"));
    await press(look, "Find references");
    await see(`${look}.innerText.includes("src/login.ts:1")`);
    await shot("references");
    await key("Escape", "Escape", 27);
    await see(`!${look}`);
    await page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...(await placeOfWord("person")) });
    await see(`${look}?.innerText.includes("Type of person")`);
    await page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
    await key("Escape", "Escape", 27);
  });

  const login = () => readFileSync(join(app, "src/login.ts"), "utf8");
  const type = async (text: string) => {
    await see(`!!${editor}?.activeElement`);
    await page.browser.call("Input.insertText", { text });
  };

  it("edits the file, and keeps what is typed until it is saved", async () => {
    assert.ok(await page.browser.evaluate(`!${button(pane, "Edit")}`), "What is committed is not edited here");
    await press(pane, "Uncommitted");
    await press(pane, "login.ts");
    await press(pane, "Edit");
    await type("// Mine\n");
    await shot("editor");
    await press(pane, "Branch");
    await press(pane, "people.ts");
    await see(`${pane}.innerText.includes("hash: string")`);
    assert.doesNotMatch(login(), /Mine/);
    await press(pane, "Uncommitted");
    await press(pane, "login.ts");
    await press(pane, "Continue editing");
    await see(`${editor}?.textContent.includes("// Mine")`);
    await press(pane, "Save");
    await see(`!${editor} && ${pane}.innerText.includes("// Mine")`);
    assert.match(login(), /^\/\/ Mine\n\/\*\* Signs/);
  });

  it("still shows what someone typed once the agent has committed the file", async () => {
    await press(pane, "Edit");
    await type("// Typed\n");
    await press(pane, "Branch");
    await press(pane, "login.ts");
    await see(`!!${pane}.querySelector("details summary")`);
    await page.browser.evaluate(`${pane}.querySelector("details summary").click()`);
    await see(`${pane}.querySelector("details pre").checkVisibility() && ${pane}.querySelector("details pre").textContent.startsWith("// Typed")`);
    await press(pane, "Drop them");
    await press(pane, "Uncommitted");
    await press(pane, "login.ts");
    await press(pane, "Edit");
    await see(`!!${editor}`);
    await press(pane, "Branch");
    await press(pane, "Uncommitted");
    await press(pane, "login.ts");
    await see(`!!${button(pane, "Edit")}`);
    assert.ok(await page.browser.evaluate(`!${pane}.innerText.includes("unsaved")`), "Nothing was typed");
  });

  it("does not bring old text back when someone leaves while it is saved", async () => {
    await press(pane, "Edit");
    await type("// Quick\n");
    await page.browser.evaluate(`(${button(pane, "Save")}.click(), ${button(pane, "Back to the list")}.click())`);
    await press(pane, "login.ts");
    await see(`${pane}.innerText.includes("// Quick")`);
    assert.match(login(), /^\/\/ Quick/);
    assert.ok(await page.browser.evaluate(`!${pane}.innerText.includes("unsaved")`));
  });

  it("never writes over what someone else changed meanwhile, unless asked", async () => {
    await press(pane, "Edit");
    await type("// Again\n");
    put("src/login.ts", `${login()}// Theirs\n`);
    await key("s", "KeyS", 83, process.platform === "darwin" ? 4 : 2);
    await see(`${pane}.innerText.includes("This file changed while you were editing")`);
    await shot("conflict");
    assert.doesNotMatch(login(), /Again/);
    await press(pane, "Save mine over it");
    await see(`!${editor} && ${pane}.innerText.includes("// Again")`);
    assert.doesNotMatch(login(), /Theirs/);
    assert.ok(await page.browser.evaluate(`!${pane}.innerText.includes("unsaved")`));
  });

  it("saves nothing outside the repository", async () => {
    const client = await page.server.client(page.as, context);
    const was = readFileSync(join(loom, "package.json"), "utf8");
    for (const path of ["outside.ts", `../${loom.split("/").at(-1)}/package.json`])
      await assert.rejects(
        client.root(async (ctx) => (await ctx.get(Helper, { session })).save?.({ conversation: at, path, was, text: "" }, ctx), context),
        /not in this repository/,
      );
    await assert.rejects(
      client.root(async (ctx) => (await ctx.get(Helper, { session })).save?.({ conversation: at, path: "README.md", was: "# App\n", text: "" }, ctx), context),
      /no uncommitted changes/,
    );
    assert.equal(readFileSync(join(loom, "package.json"), "utf8"), was);
  });

  it("goes on to the next file that is not read, and unmarks one that changes", async () => {
    const isRead = (path: string) => `${pane}.querySelector('nav [title="Mark ${path} as read"]').ariaPressed === "true"`;
    await fit({ width: 2800, height: 1000 }, false);
    await press(pane, "Branch");
    await press(pane, "Sort from A to Z");
    await press(pane, "login.ts");
    await press(pane, "Read");
    await see(`${isRead("src/login.ts")} && ${pane}.querySelector('nav [aria-current]').title === "src/people.ts"`);
    await press(`${pane}.querySelector("nav")`, "Mark test/login.test.ts as read");
    await see(`${pane}.innerText.includes("2 of 4 read")`);
    await shot("read");
    put("src/login.ts", `${login()}// More\n`);
    await press(pane, "Refresh");
    await see(`!(${isRead("src/login.ts")}) && ${isRead("test/login.test.ts")}`);
  });

  it("shows all files of the project below the changed ones", async () => {
    await press(pane, "All files in the project");
    await see(`!!${pane}.querySelector('[role="treeitem"][title="README.md"]')`);
    const items = `[...${pane}.querySelectorAll('[role="treeitem"]')].map((each) => each.title)`;
    assert.ok(await page.browser.evaluate(`!${items}.some((each) => each.startsWith("node_modules") || each === "outside.ts")`), "Git ignores these");
    await page.browser.evaluate(`${pane}.querySelector('[role="treeitem"][title="README.md"]').scrollIntoView({ block: "center" })`);
    await shot("all-files");
    await page.browser.evaluate(`${pane}.querySelector('[role="treeitem"][title="README.md"]').click()`);
    await see(`document.body.innerText.includes("6 bytes")`);
    await goToFile();
    await fit(DESKTOP, false);
    await see(`${pane}?.checkVisibility()`);
  });

  it("opens the diff of a file in a large new folder", async () => {
    await press(card("gen/100.ts"), "Open the diff");
    await see(`${pane}?.innerText.includes("export const n = 100")`);
    await press(pane, "Back to the list");
    await see(`${pane}.innerText.includes("119.ts")`);
    await press(pane, "Branch");
  });

  it("finds changed files and all others from the keyboard", async () => {
    await goToFile();
    await see(`document.activeElement?.getAttribute("aria-label") === "Find a file"`);
    await page.browser.call("Input.insertText", { text: "readme" });
    await see(`${pane}.innerText.includes("README.md")`);
    await shot("find");
    await page.browser.evaluate(`document.activeElement.select()`);
    await page.browser.call("Input.insertText", { text: "people" });
    await see(
      `${pane}.querySelectorAll("nav li").length > 0 && [...${pane}.querySelectorAll("nav li button:first-child")].every((each) => each.title.includes("people"))`,
    );
    await key("Enter", "Enter", 13);
    await see(`${pane}.innerText.includes("hash: string")`);
  });

  it("shows the list and the diff side by side where both fit", async () => {
    await fit({ width: 2400, height: 1000 }, false);
    await see(
      `${pane}.getBoundingClientRect().width >= 768 && ${pane}.querySelector("nav").checkVisibility() && !!${button("PANE", "Pick line 1")}`.replace(
        "PANE",
        pane,
      ),
    );
    await shot("wide");
  });

  it("fits a phone: the list, or one diff", async () => {
    await fit(PHONE, true);
    await see(`${pane}?.getBoundingClientRect().width <= ${PHONE.width} && !!${button(pane, "Pick line 1")}`);
    await shot("phone-diff");
    await press(pane, "Back to the list");
    await see(`${pane}.querySelector("nav").checkVisibility()`);
    await shot("phone-list");
    assert.ok(await page.browser.evaluate(`document.documentElement.scrollWidth <= ${PHONE.width}`));
    await press(pane, "login.ts");
    await see(`${button(pane, "Symbols")}?.checkVisibility()`);
    await shot("phone-symbols");
    // Nothing to press is too small for a finger, or below the screen.
    const boxes = await page.browser.evaluate<{ name: string; width: number; height: number; bottom: number }[]>(
      `[...${pane}.querySelectorAll("button")].filter((each) => each.checkVisibility() && !each.closest("[data-row]")).map((each) => { const { width, height, bottom } = each.getBoundingClientRect(); return { name: each.ariaLabel ?? each.innerText, width, height, bottom }; })`,
    );
    for (const { name, width, height, bottom } of boxes)
      assert.ok(width >= 32 && height >= 32 && bottom <= PHONE.height, `${name}: ${width} × ${height}, down to ${bottom}`);
    const next = boxes.find(({ name }) => name === "Next file");
    assert.ok(next && next.bottom > PHONE.height - 40, `The toolbar is where a thumb is, not at ${next?.bottom}`);
    await page.browser.evaluate("history.back()");
    await see(`${pane}.querySelector("nav").checkVisibility()`);
    await press(pane, "login.ts");
  });

  it("picks and comments with a finger", async () => {
    await press(pane, "Lines");
    const touch = (type: string, at?: { x: number; y: number }) => page.browser.call("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
    await see(`!!${pane}.querySelector("[data-row] button")`);
    const at = async (line: number) => placeOfNumber(line);
    await touch("touchStart", await at(8));
    await touch("touchEnd");
    await see(`${writing}?.innerText.includes("Line 8")`);
    assert.ok(
      await page.browser.evaluate(`${writing}.getBoundingClientRect().bottom <= ${button(pane, "Next file")}.getBoundingClientRect().top + 1`),
      "All of the field is in sight",
    );
    assert.ok(await page.browser.evaluate(`document.activeElement?.tagName !== "TEXTAREA"`), "The keyboard stays away until someone wants to type");
    // From the picked line upwards.
    await touch("touchStart", await at(8));
    await touch("touchMove", await at(7));
    await touch("touchMove", await at(6));
    await see(`${pane}.querySelectorAll("[data-picked]").length > 2 && !${writing}`);
    await touch("touchEnd");
    await see(`${writing}?.innerText.includes("Lines 6–8")`);
    await shot("phone-picked");
    await page.browser.evaluate(`${writing}.querySelector("textarea").focus()`);
    assert.equal(await page.browser.evaluate(`getComputedStyle(${writing}.querySelector("textarea")).fontSize`), "16px", "iOS zooms in on less");
    await page.browser.call("Input.insertText", { text: "Why not one line?" });
    await see(`!${button(pane, "Next file")}.checkVisibility()`);
    await press(writing, "Comment");
    await see(`!!${button(pane, "Send 1 comment")}`);
    await shot("phone-commented");
    assert.ok(await page.browser.evaluate(`document.documentElement.scrollWidth <= ${PHONE.width} && ${pane}.scrollWidth <= ${PHONE.width}`));
    await goToFile();
    await see(`document.activeElement?.getAttribute("aria-label") === "Find a file" && document.activeElement.checkVisibility()`);
  });
});
