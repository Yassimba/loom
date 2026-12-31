import { basename } from 'node:path';
import { getCapabilities, hyperlink, Spacer, Text, type TUI } from '@earendil-works/pi-tui';
import type { Link } from './link.ts';
import { mentions } from './mentions.ts';
import { browse } from './panels/tree.ts';
import type { Panel } from './panels/panel.ts';
import { pasteElsewhere } from './paste.ts';
import {
  type AgentSessionRuntime,
  BUILTIN_SLASH_COMMANDS,
  createCompactionSummaryMessage,
  DynamicBorder,
  LoginDialogComponent,
  ModelSelectorComponent,
  PiScreen,
  SettingsSelectorComponent,
  theme,
  ThemedText,
} from './pi.ts';
import { searchFiles, uploadFile } from './roam/files.ts';
import { signInToRadius } from './roam/radius-account.ts';
import { isDraft } from './roam/things.ts';
import type { Sessions } from './runtime.ts';
import type { RoamSession } from './session.ts';
import { line, reason } from './text.ts';

const CHANGELOG = 'https://github.com/Yassimba/loom/blob/main/CHANGELOG.md';

const ELSEWHERE: Record<string, string> = {
  share: 'Open Pi Roam to share a session.',
  trust: 'Pi Roam decides what an agent may do in a folder.',
  fork: 'Pi Roam cannot fork a session. /tree brings back an earlier message.',
  clone: 'Pi Roam cannot clone a session.',
  import: 'Pi Roam cannot import session files. /export writes one.',
  bug: 'Report a problem at https://github.com/Yassimba/loom/issues.',
  changelog: `See ${CHANGELOG}.`,
};
const OWN = ['login', 'logout'];
for (let i = BUILTIN_SLASH_COMMANDS.length - 1; i >= 0; i--)
  if ([...OWN, ...Object.keys(ELSEWHERE)].includes(BUILTIN_SLASH_COMMANDS[i].name))
    (BUILTIN_SLASH_COMMANDS as unknown[]).splice(i, 1);

const WORDS: Record<string, string> = {
  tree: 'Browse this conversation and reuse an earlier message',
  quit: 'Leave without stopping the agent',
  reload: 'Reload extensions, themes and keybindings',
};
for (const command of BUILTIN_SLASH_COMMANDS as { name: string; description: string }[])
  command.description = WORDS[command.name] ?? command.description;

const OF_SCREEN = [
  'autocompact',
  'show-images',
  'image-width-cells',
  'theme',
  'hide-thinking',
  'mermaid-rendering',
  'show-link-urls',
  'double-escape-action',
  'tree-filter-mode',
  'show-hardware-cursor',
  'editor-padding',
  'output-padding',
  'autocomplete-max-visible',
  'clear-on-shrink',
  'terminal-progress',
  'tui-mode',
  'fullscreen-exit-output',
  'fullscreen-scrollbar',
  'fullscreen-copy-on-select',
  'fullscreen-wheel-scroll-lines',
];

export class Screen extends PiScreen {
  readonly #link: Link;
  readonly #sessions: Sessions;
  resume: () => void = () => {};
  reread: () => void = () => {};
  leaving: () => void = () => {};

  constructor(
    runtime: AgentSessionRuntime,
    options: ConstructorParameters<typeof PiScreen>[1],
    link: Link,
    sessions: Sessions,
  ) {
    super(runtime, options);
    this.#link = link;
    this.#sessions = sessions;
    this.#ownKeys();
    const { reload } = this.keybindings;
    this.keybindings.reload = () => {
      reload.call(this.keybindings);
      this.#ownKeys();
    };
    const footer = this.footer as unknown as { getSessionStats(): { usageTotals: object } };
    const stats = footer.getSessionStats;
    footer.getSessionStats = () => {
      const { usage, spend } = this.#shown;
      const now = stats.call(footer);
      return { ...now, usageTotals: { ...now.usageTotals, ...usage, cost: spend?.total ?? 0 } };
    };
  }

  get #shown(): RoamSession {
    return this.#sessions.current;
  }

  /** Pi has no default key for the session picker. */
  #ownKeys() {
    this.keybindings.setUserBindings({
      'app.session.resume': 'ctrl+r',
      ...this.keybindings.getUserBindings(),
    });
  }

  #ready: Promise<void> | undefined;
  /** Resolves once Loom accepts messages. Pi's own `init` returns too early when it already started. */
  init() {
    this.#ready ??= super.init();
    return this.#ready;
  }

  updateTerminalTitle() {
    const { name, details } = this.#shown;
    const folder = basename(details.location?.folder || this.sessionManager.getCwd());
    this.ui.terminal.setTitle(line(['loom', name, folder].filter(Boolean).join(' - ')));
  }
  getChangelogForDisplay() {}
  getExtensionChangelogUpdates() {
    return [];
  }
  async checkForPackageUpdates() {
    return [];
  }
  async maybeWarnAboutAnthropicSubscriptionAuth() {}
  renderProjectTrustWarningIfNeeded() {}
  maybeSaveImplicitProjectTrustAfterReload() {
    return false;
  }
  maybeShowInstallChangeWarning() {}
  maybeSuggestBugReport() {}
  /** Pi would save the crash for /bug and mention it at its next start. */
  recordCrash() {
    return false;
  }
  crashReportInstructions() {
    return `Report it at https://github.com/Yassimba/loom/issues.`;
  }
  getAutocompleteSourceTag() {}
  shouldShowStartupHeader() {
    return false;
  }
  shouldShowStartupDetails() {
    return false;
  }

  applyRuntimeSettings() {
    super.applyRuntimeSettings();
    if (!this.#shown.directory) this.footerDataProvider.setCwd('/');
    this.showPlace();
  }

  showPlace(offline?: string) {
    const { details, project, canSend } = this.#shown;
    const { elsewhere, online } = this.#link;
    const scratch = isDraft(details) && details.scratch !== undefined;
    const place = project
      ? ''
      : `No project · ${scratch ? 'starts in a new empty folder' : '/project makes one'}`;
    const text = this.#link.online
      ? [
          elsewhere && `On ${elsewhere}`,
          !canSend && 'Read only',
          !this.session.model && 'No model · /model chooses one',
          place,
        ]
          .filter(Boolean)
          .join(' · ')
      : offline;
    this.footerDataProvider.setExtensionStatus('loom', line(text ?? 'Reconnecting to Pi Roam…') || undefined);
    if (this.isInitialized) this.ui.requestRender();
  }

  showSummary(text: string, tokensBefore: number) {
    this.addMessageToChat(createCompactionSummaryMessage(text, tokensBefore, new Date().toISOString()));
    this.ui.requestRender();
  }

  /** When Pi redraws, it gives older status lines the newest text. Keep each line's own text. */
  showStatus(text: string) {
    super.showStatus(text);
    if (this.lastStatusText) this.lastStatusText.build = () => theme.fg('dim', text);
  }

  tellUpdate(version: string) {
    const border = () => new DynamicBorder((text) => theme.fg('warning', text));
    const muted = (text: string) => theme.fg('muted', text);
    const words = () => {
      const url = theme.fg('accent', CHANGELOG);
      return [
        theme.bold(theme.fg('warning', 'Update Available')),
        muted(`New version ${version} is available. Run `) + theme.fg('accent', 'loom update'),
        muted('Changelog: ') + (getCapabilities().hyperlinks ? hyperlink(url, CHANGELOG) : url),
      ].join('\n');
    };
    for (const part of [new Spacer(1), border(), new ThemedText(words, 1, 0), border()])
      this.chatContainer.addChild(part);
    this.ui.requestRender();
  }

  setupEditorSubmitHandler() {
    super.setupEditorSubmitHandler();
    const { onSubmit } = this.defaultEditor;
    this.defaultEditor.onSubmit = (text) => {
      const name = text.trim().match(/^\/(\S+)/)?.[1] ?? '';
      if (OWN.includes(name)) {
        this.editor.setText('');
        // Pi would run its own command before Loom's.
        return this.#caught(() => this.session.prompt(text.trim()));
      }
      const instead = Object.hasOwn(ELSEWHERE, name) && ELSEWHERE[name];
      if (!instead) return this.#caught(async () => onSubmit?.(text));
      this.editor.setText('');
      this.showStatus(instead);
    };
  }

  /** Pi assumes that sending always works. Here the connection may be down. */
  #caught(send: () => Promise<void>) {
    return send().catch((error) => this.showError(reason(error)));
  }
  handleFollowUp() {
    return this.#caught(() => super.handleFollowUp());
  }

  createBaseAutocompleteProvider() {
    const { details, directory } = this.#shown;
    return mentions(
      super.createBaseAutocompleteProvider(),
      () => this.#shown.skills,
      directory ? undefined : async (query) => searchFiles(this.#link.client, details, query),
    );
  }

  giveBack(text: string) {
    const typed = this.editor.getExpandedText?.() ?? this.editor.getText();
    this.editor.setText([text, typed].filter((each) => each.trim()).join('\n\n'));
    this.ui.requestRender();
  }

  /** Pi clears its queue at once. Here Roam must first say which messages were still waiting. */
  restoreQueuedMessagesToEditor(options?: { abort?: boolean }) {
    if (options?.abort) void this.session.abort();
    else this.handleDequeue();
    return 0;
  }
  handleDequeue() {
    this.#shown.dequeue().then(
      (any) => any || this.showStatus('You have no queued messages'),
      (error) => this.showError(reason(error)),
    );
  }

  async handleClipboardPaste() {
    const { details, directory } = this.#shown;
    if (directory || !this.#link.online) return super.handleClipboardPaste();
    try {
      const { client, send } = this.#link;
      const files = await pasteElsewhere((name, body) => uploadFile(client, details, send, name, body));
      if (!files.length) return super.handleClipboardPaste();
      this.editor.insertTextAtCursor?.(files.join(' ') + ' ');
      this.ui.requestRender();
    } catch (error) {
      this.showError(reason(error));
    }
  }

  readonly show: Panel = (make) =>
    new Promise((resolve) => {
      this.showSelector((done) => {
        const component = make(this.ui as TUI, (answer) => {
          done();
          this.ui.requestRender();
          resolve(answer);
        });
        return { component, focus: component };
      });
    });

  showSelector(create: Parameters<PiScreen['showSelector']>[0]) {
    super.showSelector((done) => {
      const made = create(done);
      const { component } = made;
      if (component instanceof SettingsSelectorComponent) leaveOut(component);
      // Without a scope, Pi's third row suggests /login. Here /login doesn't add models.
      if (component instanceof ModelSelectorComponent && !this.session.scopedModels.length)
        component.children[2] = new Text(
          theme.fg('warning', 'These are the models this session may use.'),
          0,
          0,
        );
      return made;
    });
  }

  async signInToRadius(): Promise<void> {
    let done = () => {};
    const dialog = new LoginDialogComponent(
      this.ui as TUI,
      'radius',
      () => {},
      'Radius',
      'Sign in to Radius',
    );
    this.showSelector((close) => {
      done = close;
      return { component: dialog, focus: dialog };
    });
    try {
      await signInToRadius({
        signal: dialog.signal,
        prompt: (prompt) => this.showAuthPrompt(dialog, prompt, 'radius'),
        notify: (event) => this.notifyAuthDialog(dialog, event),
      });
    } finally {
      done();
      this.ui.requestRender();
    }
  }

  showSessionSelector() {
    this.resume();
  }
  showUserMessageSelector() {
    this.showTreeSelector();
  }
  showTreeSelector() {
    void this.#tree().catch((error) => this.showError(reason(error)));
  }

  async #tree() {
    const shown = this.#shown;
    const filter = this.settingsManager.getTreeFilterMode();
    const entry = await browse(await shown.whole(), shown.id ?? '', this.show, this.ui.terminal.rows, filter);
    if (!entry) return;
    if (
      entry.type === 'message' &&
      entry.message.role === 'user' &&
      typeof entry.message.content === 'string'
    )
      this.giveBack(entry.message.content);
    else this.showStatus('Pick one of your own messages to reuse it');
  }

  async handleReloadCommand() {
    if (this.#link.online && !this.session.isStreaming) {
      await this.#sessions.readExtensions();
      this.reread();
      const loader = this.session.resourceLoader as unknown as { extensionFactories: unknown };
      loader.extensionFactories = this.#sessions.factories();
    }
    await super.handleReloadCommand();
    this.showPlace();
  }

  /** Pi would exit when a session can't be opened. Keep the current one on screen. */
  async handleFatalRuntimeError(prefix: string, error: unknown) {
    this.showError(`${prefix}: ${reason(error)}`);
    return { cancelled: true };
  }

  stop(...args: unknown[]) {
    super.stop(...args);
    if (!this.isShuttingDown) return;
    this.leaving();
    const { id } = this.#shown;
    const { settingsManager: settings } = this;
    const hint =
      settings.getTuiMode() === 'fullscreen' && settings.getFullscreenExitOutput() === 'resume-hint';
    if (hint && id) console.log(`Resume this session with: loom --session ${id}`);
  }
}

function leaveOut(panel: SettingsSelectorComponent) {
  const list = panel.getSettingsList() as unknown as { items: { id: string }[]; filteredItems: object[] };
  list.items = list.items.filter(({ id }) => OF_SCREEN.includes(id));
  list.filteredItems = list.items;
}
