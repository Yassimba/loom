// Loom's one door to Pi. Pi's components read a global theme and a global key manager that Pi's own startup sets,
// so this file sets both before it hands out anything: take Pi's parts from here and they are ready to draw.
//
// Some of what Loom uses is not exported by the package's entry point and is reached at the files themselves. Those
// imports are all below, so this is the one file a Pi upgrade can break; pi-coding-agent is pinned for that reason.
import { initTheme, SettingsManager } from '@earendil-works/pi-coding-agent';
import { setKeybindings } from '@earendil-works/pi-tui';
import { KeybindingsManager } from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/keybindings.js';

initTheme(SettingsManager.create(process.cwd()).getTheme());
/** The one set of keys, for Loom and for Pi's editor, lists and pickers. */
export const keys = new KeybindingsManager();
setKeybindings(keys);

export {
  AssistantMessageComponent,
  BashExecutionComponent,
  CompactionSummaryMessageComponent,
  copyToClipboard,
  createEventBus,
  createBashToolDefinition,
  createEditToolDefinition,
  createFindToolDefinition,
  createGrepToolDefinition,
  createLocalBashOperations,
  createLsToolDefinition,
  createPowerShellToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
  CURRENT_SESSION_VERSION,
  CustomEditor,
  type AutocompleteProviderFactory,
  ExtensionEditorComponent,
  type Extension,
  type ExtensionFactory,
  type ExtensionShortcut,
  ExtensionInputComponent,
  ExtensionRunner,
  ExtensionSelectorComponent,
  type ExtensionUIContext,
  type ExtensionUIDialogOptions,
  FooterComponent,
  getAgentDir,
  getMarkdownTheme,
  type MarkdownTransformer,
  ModelSelectorComponent,
  SessionManager,
  SessionSelectorComponent,
  SettingsManager,
  SettingsSelectorComponent,
  ThinkingSelectorComponent,
  Theme,
  type ToolDefinition,
  ToolExecutionComponent,
  TreeSelectorComponent,
  type ToolRenderers,
  type TruncationResult,
  UserMessageComponent,
  type WorkingIndicatorOptions,
} from '@earendil-works/pi-coding-agent';
export { KeybindingsManager };
export {
  getAvailableThemes,
  getAvailableThemesWithPaths,
  getEditorTheme,
  getThemeByName,
  theme,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js';
export {
  CompactionStatusIndicator,
  WorkingStatusIndicator,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/status-indicator.js';
export { InteractiveThemeController } from '../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme-controller.js';
export type { ReplacedSessionContext } from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.js';
export { createJiti } from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/jiti-loader.js';
/** What Pi gives extensions to import. It brings every provider, so it loads only when there is an extension. */
export const modulesOfPi = async (): Promise<Record<string, unknown>> =>
  (await import('../../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/virtual-modules.js'))
    .VIRTUAL_MODULES;
export {
  createExtensionRuntime,
  loadExtensionFromFactory,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/loader.js';
export { editInExternalEditor } from '../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/external-editor.js';
export { getToolPath } from '../../node_modules/@earendil-works/pi-coding-agent/dist/utils/tools-manager.js';
export { openBrowser } from '../../node_modules/@earendil-works/pi-coding-agent/dist/utils/open-browser.js';
export { FooterDataProvider } from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/footer-data-provider.js';
export { exportFromFile } from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/export-html/index.js';
export {
  type BashResult,
  executeBashWithOperations,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/bash-executor.js';
export { bashExecutionToText } from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/messages.js';
export { DynamicBorder } from '../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/dynamic-border.js';
export { keyDisplayText } from '../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/keybinding-hints.js';
export { ScopedModelsSelectorComponent } from '../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/scoped-models-selector.js';
export {
  findExactModelReferenceMatch,
  resolveModelScopeFromModels,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/model-resolver.js';
export {
  readClipboardFilePaths,
  readClipboardText,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/utils/clipboard.js';
export {
  extensionForImageMimeType,
  readClipboardImage,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/utils/clipboard-image.js';
export { ThemedText } from '../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/themed-text.js';
export {
  detectInstallMethod,
  getSelfUpdateCommand,
  getSelfUpdateUnavailableInstruction,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/config.js';
export {
  spawnProcess,
  waitForChildProcess,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/utils/child-process.js';
export { fetchWithRetry } from '../../node_modules/@earendil-works/pi-coding-agent/dist/utils/management-http.js';
export {
  comparePackageVersions,
  formatVersionCheckError,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/utils/version-check.js';
export {
  cleanupWindowsSelfUpdateQuarantine,
  quarantineWindowsNativeDependencies,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/utils/windows-self-update.js';
