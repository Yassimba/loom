import type { Component } from '@earendil-works/pi-tui';
import {
  getAvailableThemes,
  type InteractiveThemeController,
  type SettingsManager,
  SettingsSelectorComponent,
} from '../pi.ts';

/** Pi's settings that Loom follows. The others only change Pi itself, so Loom does not show them. */
const followed = new Set([
  'autocompact',
  'show-images',
  'image-width-cells',
  'theme',
  'hide-thinking',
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
]);

type Config = ConstructorParameters<typeof SettingsSelectorComponent>[0];
type Callbacks = ConstructorParameters<typeof SettingsSelectorComponent>[1];

/** Pi's `/settings`, on Pi's own settings file. `changed` hears of every change but auto-compact, which is the session's. */
export function settingsPanel(
  settings: SettingsManager,
  themes: InteractiveThemeController,
  autoCompact: { on: boolean; change: (on: boolean) => void },
  changed: () => void,
  finish: () => void,
): Component {
  const config: Partial<Config> = {
    autoCompact: autoCompact.on,
    availableDefaultModels: [],
    availableThinkingLevels: [],
    modelThinkingLevels: {},
    warnings: {},
    notices: settings.getNotices(),
    showImages: settings.getShowImages(),
    imageWidthCells: settings.getImageWidthCells(),
    currentTheme: themes.getThemeSelection() ?? '',
    terminalTheme: themes.getTerminalTheme(),
    availableThemes: getAvailableThemes(),
    hideThinkingBlock: settings.getHideThinkingBlock(),
    doubleEscapeAction: settings.getDoubleEscapeAction(),
    treeFilterMode: settings.getTreeFilterMode(),
    showHardwareCursor: settings.getShowHardwareCursor(),
    editorPaddingX: settings.getEditorPaddingX(),
    outputPad: settings.getOutputPad(),
    autocompleteMaxVisible: settings.getAutocompleteMaxVisible(),
    clearOnShrink: settings.getClearOnShrink(),
    showTerminalProgress: settings.getShowTerminalProgress(),
    tuiMode: settings.getTuiMode(),
    fullscreenExitOutput: settings.getFullscreenExitOutput(),
    fullscreenScrollbar: settings.getFullscreenScrollbar(),
    fullscreenCopyOnSelect: settings.getFullscreenCopyOnSelect(),
    fullscreenWheelScrollLines: settings.getFullscreenWheelScrollLines(),
  };
  const save =
    <T>(set: (value: T) => void) =>
    (value: T) => {
      set.call(settings, value);
      changed();
    };
  const callbacks: Partial<Callbacks> = {
    onAutoCompactChange: autoCompact.change,
    onShowImagesChange: save(settings.setShowImages),
    onImageWidthCellsChange: save(settings.setImageWidthCells),
    onThemeChange(theme) {
      settings.setTheme(theme);
      themes.setThemeSetting(theme);
    },
    onThemePreview: (theme) => themes.preview(theme),
    onHideThinkingBlockChange: save(settings.setHideThinkingBlock),
    onDoubleEscapeActionChange: save(settings.setDoubleEscapeAction),
    onTreeFilterModeChange: save(settings.setTreeFilterMode),
    onShowHardwareCursorChange: save(settings.setShowHardwareCursor),
    onEditorPaddingXChange: save(settings.setEditorPaddingX),
    onOutputPadChange: save(settings.setOutputPad),
    onAutocompleteMaxVisibleChange: save(settings.setAutocompleteMaxVisible),
    onClearOnShrinkChange: save(settings.setClearOnShrink),
    onShowTerminalProgressChange: save(settings.setShowTerminalProgress),
    onTuiModeChange: save(settings.setTuiMode),
    onFullscreenExitOutputChange: save(settings.setFullscreenExitOutput),
    onFullscreenScrollbarChange: save(settings.setFullscreenScrollbar),
    onFullscreenCopyOnSelectChange: save(settings.setFullscreenCopyOnSelect),
    onFullscreenWheelScrollLinesChange: save(settings.setFullscreenWheelScrollLines),
    onCancel: finish,
  };
  // What is left out belongs to the rows taken away below.
  const panel = new SettingsSelectorComponent(config as Config, callbacks as Callbacks);
  const list = panel.getSettingsList();
  const rows = list as unknown as { items: { id: string }[]; filteredItems: { id: string }[] };
  rows.items = rows.filteredItems = rows.items.filter(({ id }) => followed.has(id));
  return {
    capturesViewportInput: true,
    render: (width: number) => panel.render(width),
    invalidate: () => panel.invalidate(),
    handleInput: (data: string) => list.handleInput(data),
  } as Component;
}
