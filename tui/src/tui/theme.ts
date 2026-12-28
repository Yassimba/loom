// Pi's theme, as its own screens read it. The package's entry point exports the tool boxes and message blocks but not
// the theme they are coloured from, so this reaches the file itself; pi-coding-agent is pinned for that reason.
// `tool.ts` loads the theme named in the person's Pi settings before anything here is called.
// Pi's spinner for the editor's border and its key names for hints come the same way.
export { keyDisplayText } from '../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/keybinding-hints.js';
export {
  CompactionStatusIndicator,
  WorkingStatusIndicator,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/status-indicator.js';
export { DynamicBorder } from '../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/dynamic-border.js';
export {
  getEditorTheme,
  theme,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js';
// Pi's key manager: its actions, their defaults and how it reads keybindings.json. The entry point exports only its type.
export { KeybindingsManager } from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/keybindings.js';
