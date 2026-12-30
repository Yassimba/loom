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

/** Pi's commands that have no meaning here, with what to do instead. */
const ELSEWHERE: Record<string, string> = {
  share: 'Share a session in Pi Roam.',
  trust: 'Pi Roam decides what an agent may do in a folder.',
  fork: 'Pi Roam keeps one line of conversation. /tree brings back an earlier message.',
  clone: 'Pi Roam keeps one line of conversation.',
  import: 'Pi Roam does not take session files. /export writes one.',
  bug: 'Report a problem at https://github.com/Yassimba/loom/issues.',
  changelog: `See ${CHANGELOG}.`,
};
/** Pi's commands that Loom has its own of. */
const OWN = ['login', 'logout'];
for (let i = BUILTIN_SLASH_COMMANDS.length - 1; i >= 0; i--)
  if ([...OWN, ...Object.keys(ELSEWHERE)].includes(BUILTIN_SLASH_COMMANDS[i].name))
    (BUILTIN_SLASH_COMMANDS as unknown[]).splice(i, 1);

/** Where Pi's words say something else than what happens here. */
const WORDS: Record<string, string> = {
  tree: 'Browse this conversation and take back an earlier message',
  quit: 'Leave without stopping the agent',
  reload: 'Load extensions, themes and keybindings again',
};
for (const command of BUILTIN_SLASH_COMMANDS as { name: string; description: string }[])
  command.description = WORDS[command.name] ?? command.description;

/** Pi's settings that change this screen. The others change how Pi runs an agent, and here Roam runs it. */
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

/** Pi's screen over Roam's sessions. What is not changed here is Pi's own. */
export class Screen extends PiScreen {
  readonly #link: Link;
  readonly #sessions: Sessions;
  /** Shows the picker of sessions. */
  resume: () => void = () => {};
  /** Hears that the files of extensions were read again. */
  reread: () => void = () => {};
  /** Hears that Loom is about to end. */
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
    // Pi adds up what the messages used. Roam also knows what the subagents and tools did.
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

  /** Pi leaves the session picker without a key. */
  #ownKeys() {
    this.keybindings.setUserBindings({
      'app.session.resume': 'ctrl+r',
      ...this.keybindings.getUserBindings(),
    });
  }

  #ready: Promise<void> | undefined;
  /** Settles once Loom takes messages. Pi's own returns at once when it has begun already. */
  init() {
    this.#ready ??= super.init();
    return this.#ready;
  }

  // ---- What Pi says about itself -------------------------------------------------------------------------------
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
  /** Pi keeps its crashes for its own /bug, and would tell of this one at its next start. */
  recordCrash() {
    return false;
  }
  crashReportInstructions() {
    return `Report it at https://github.com/Yassimba/loom/issues.`;
  }
  /** Where a command comes from says little here: it is Loom's, a plugin's or the person's own. */
  getAutocompleteSourceTag() {}
  shouldShowStartupHeader() {
    return false;
  }
  shouldShowStartupDetails() {
    return false;
  }

  // ---- The line under the footer, and the footer --------------------------------------------------------------
  applyRuntimeSettings() {
    super.applyRuntimeSettings();
    // A folder elsewhere may have the name of one here.
    if (!this.#shown.directory) this.footerDataProvider.setCwd('/');
    this.showPlace();
  }

  /** Says what matters about where the session is. */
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
    this.footerDataProvider.setExtensionStatus('loom', line(text ?? 'Reconnecting to Roam…') || undefined);
    if (this.isInitialized) this.ui.requestRender();
  }

  showSummary(text: string, tokensBefore: number) {
    this.addMessageToChat(createCompactionSummaryMessage(text, tokensBefore, new Date().toISOString()));
    this.ui.requestRender();
  }

  /** Pi gives every older line the words of the newest when it draws them again. */
  showStatus(text: string) {
    super.showStatus(text);
    if (this.lastStatusText) this.lastStatusText.build = () => theme.fg('dim', text);
  }

  /** A newer Loom, told in the conversation as Pi tells of a newer Pi. */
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

  // ---- What is typed --------------------------------------------------------------------------------------------
  setupEditorSubmitHandler() {
    super.setupEditorSubmitHandler();
    const { onSubmit } = this.defaultEditor;
    this.defaultEditor.onSubmit = (text) => {
      const name = text.trim().match(/^\/(\S+)/)?.[1] ?? '';
      if (OWN.includes(name)) {
        this.editor.setText('');
        // Pi would run its own before it looks at those of extensions.
        return this.#caught(() => this.session.prompt(text.trim()));
      }
      const instead = Object.hasOwn(ELSEWHERE, name) && ELSEWHERE[name];
      if (!instead) return this.#caught(async () => onSubmit?.(text));
      this.editor.setText('');
      this.showStatus(instead);
    };
  }

  /** Pi takes it that a message to a working agent arrives. Here Roam may be out of reach. */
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

  /** Puts text back in front of what is being typed, losing neither. */
  giveBack(text: string) {
    const typed = this.editor.getExpandedText?.() ?? this.editor.getText();
    this.editor.setText([text, typed].filter((each) => each.trim()).join('\n\n'));
    this.ui.requestRender();
  }

  /** Pi clears its queue at once. Roam says which messages were still waiting. */
  restoreQueuedMessagesToEditor(options?: { abort?: boolean }) {
    if (options?.abort) void this.session.abort();
    else this.handleDequeue();
    return 0;
  }
  handleDequeue() {
    this.#shown.dequeue().then(
      (any) => any || this.showStatus('No queued messages of yours to take back'),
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

  // ---- Panels ---------------------------------------------------------------------------------------------------
  /** Shows a panel in place of the editor until it finishes. */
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
      // Without a scope Pi's third row says to use /login, which is Roam's here.
      if (component instanceof ModelSelectorComponent && !this.session.scopedModels.length)
        component.children[2] = new Text(
          theme.fg('warning', 'Showing the models this Roam session may use.'),
          0,
          0,
        );
      return made;
    });
  }

  /** Signs in to Radius with the dialog Pi has for it. */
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
    else this.showStatus('Roam keeps one line of conversation: pick one of your messages to reuse it');
  }

  // ---- Beginning and end ----------------------------------------------------------------------------------------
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

  /** Pi ends when a session cannot be opened. Here the one on screen is still good. */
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

/** Leaves only the settings of the screen in Pi's settings panel. */
function leaveOut(panel: SettingsSelectorComponent) {
  const list = panel.getSettingsList() as unknown as { items: { id: string }[]; filteredItems: object[] };
  list.items = list.items.filter(({ id }) => OF_SCREEN.includes(id));
  list.filteredItems = list.items;
}
