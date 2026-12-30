// Loom's one door to Pi. Some of what Loom uses is not exported by the package's entry point and is reached at the
// files themselves, and Pi's screen is one class whose parts are private. Both are below, so this is the one file a Pi
// upgrade can break. pi-coding-agent is pinned for that reason.
import {
  type AgentSession,
  type AgentSessionRuntime,
  InteractiveMode,
  type InteractiveModeOptions,
  type LoginDialogComponent,
  type SessionManager,
  type SettingsManager,
} from '@earendil-works/pi-coding-agent';
import type { AuthEvent, AuthPrompt } from '@earendil-works/pi-ai';
import type {
  AutocompleteProvider,
  Component,
  Container,
  EditorComponent,
  TUI,
} from '@earendil-works/pi-tui';
import type { FooterDataProvider } from '../node_modules/@earendil-works/pi-coding-agent/dist/core/footer-data-provider.js';
import { KeybindingsManager } from '../node_modules/@earendil-works/pi-coding-agent/dist/core/keybindings.js';
import type { FooterComponent } from '@earendil-works/pi-coding-agent';

type Selector = { component: Component; focus: Component; dispose?: () => void };

/** The parts of Pi's screen that Loom changes or calls. */
export interface PiScreen {
  readonly session: AgentSession;
  readonly sessionManager: SessionManager;
  readonly settingsManager: SettingsManager;
  readonly runtimeHost: AgentSessionRuntime;
  ui: TUI;
  readonly renderer: { getFocusedComponent(): Component | null };
  editor: EditorComponent & { getExpandedText?(): string; isShowingAutocomplete?(): boolean };
  defaultEditor: { onSubmit?: (text: string) => void | Promise<void> };
  chatContainer: Container;
  footer: FooterComponent;
  footerDataProvider: FooterDataProvider;
  keybindings: KeybindingsManager;
  isShuttingDown: boolean;
  isInitialized: boolean;
  lastSigintTime: number;
  init(): Promise<void>;
  run(): Promise<void>;
  stop(...args: unknown[]): void;
  shutdown(options?: { fromSignal?: boolean }): Promise<void>;
  applyRuntimeSettings(): void;
  createBaseAutocompleteProvider(): AutocompleteProvider;
  setupAutocompleteProvider(): void;
  setupEditorSubmitHandler(): void;
  updateTerminalTitle(): void;
  updateEditorBorderColor(): void;
  showSelector(create: (done: () => void) => Selector): void;
  showTreeSelector(): void;
  showUserMessageSelector(): void;
  showSessionSelector(): void;
  showModelSelector(search?: string): void;
  addMessageToChat(message: object): void;
  showStatus(text: string): void;
  lastStatusText?: { build: () => string };
  showError(text: string): void;
  showWarning(text: string): void;
  restoreQueuedMessagesToEditor(options?: { abort?: boolean }): number;
  handleDequeue(): void;
  handleFollowUp(): Promise<void>;
  handleClipboardPaste(): Promise<void>;
  handleReloadCommand(): Promise<void>;
  showAuthPrompt(dialog: LoginDialogComponent, prompt: AuthPrompt, provider: string): Promise<string>;
  notifyAuthDialog(dialog: LoginDialogComponent, event: AuthEvent): void;
  handleFatalRuntimeError(prefix: string, error: unknown): Promise<{ cancelled: boolean }>;
}
export { KeybindingsManager };
export const PiScreen = InteractiveMode as unknown as new (
  runtime: AgentSessionRuntime,
  options?: InteractiveModeOptions,
) => PiScreen;

export {
  type AgentSession,
  type AgentSessionRuntime,
  copyToClipboard,
  createAgentSessionFromServices,
  createAgentSessionRuntime,
  createAgentSessionServices,
  CURRENT_SESSION_VERSION,
  DynamicBorder,
  type ExtensionAPI,
  type ExtensionCommandContext,
  type ExtensionContext,
  type ExtensionFactory,
  ExtensionRunner,
  getAgentDir,
  type InlineExtension,
  initTheme,
  LoginDialogComponent,
  ModelRuntime,
  ModelSelectorComponent,
  SessionManager,
  SessionSelectorComponent,
  SettingsManager,
  SettingsSelectorComponent,
  type Theme,
  TreeSelectorComponent,
} from '@earendil-works/pi-coding-agent';
/** The list `/` offers. Loom takes out what makes no sense in Roam. */
export { BUILTIN_SLASH_COMMANDS } from '../node_modules/@earendil-works/pi-coding-agent/dist/core/slash-commands.js';
export { theme } from '../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js';
export { createJiti } from '../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/jiti-loader.js';
/** What Pi gives extensions to import. It brings every provider, so it loads only when there is an extension. */
export const modulesOfPi = async (): Promise<Record<string, unknown>> =>
  (await import('../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/virtual-modules.js'))
    .VIRTUAL_MODULES;
export { getRadiusGatewayUrl } from '../node_modules/@earendil-works/pi-coding-agent/dist/core/radius.js';
export { createProcessLoginTerminal } from '../node_modules/@earendil-works/pi-coding-agent/dist/cli/auth-terminal.js';
export { showStartupSelector } from '../node_modules/@earendil-works/pi-coding-agent/dist/cli/startup-ui.js';
export type { AuthInteraction } from '@earendil-works/pi-ai';
export { radiusProvider } from '@earendil-works/pi-ai/providers/radius';
export { exportFromFile } from '../node_modules/@earendil-works/pi-coding-agent/dist/core/export-html/index.js';
export {
  bashExecutionToText,
  createCompactionSummaryMessage,
} from '../node_modules/@earendil-works/pi-coding-agent/dist/core/messages.js';
export { ThemedText } from '../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/themed-text.js';
export { resolveModelScopeFromModels } from '../node_modules/@earendil-works/pi-coding-agent/dist/core/model-resolver.js';
export { readClipboardFilePaths } from '../node_modules/@earendil-works/pi-coding-agent/dist/utils/clipboard.js';
export {
  extensionForImageMimeType,
  readClipboardImage,
} from '../node_modules/@earendil-works/pi-coding-agent/dist/utils/clipboard-image.js';
export {
  detectInstallMethod,
  getSelfUpdateCommand,
  getSelfUpdateUnavailableInstruction,
} from '../node_modules/@earendil-works/pi-coding-agent/dist/config.js';
export {
  spawnProcess,
  waitForChildProcess,
} from '../node_modules/@earendil-works/pi-coding-agent/dist/utils/child-process.js';
export { fetchWithRetry } from '../node_modules/@earendil-works/pi-coding-agent/dist/utils/management-http.js';
export {
  comparePackageVersions,
  formatVersionCheckError,
} from '../node_modules/@earendil-works/pi-coding-agent/dist/utils/version-check.js';
export {
  cleanupWindowsSelfUpdateQuarantine,
  quarantineWindowsNativeDependencies,
} from '../node_modules/@earendil-works/pi-coding-agent/dist/utils/windows-self-update.js';
