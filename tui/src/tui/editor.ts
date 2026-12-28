import { CustomEditor } from '@earendil-works/pi-coding-agent';
import { getKeybindings } from '@earendil-works/pi-tui';
import { Commands } from './commands.ts';

/** Pi's editor for one session. Tab on a folder suggested for `/add-dir` shows the folders inside it. */
export class Editor extends CustomEditor {
  readonly commands = new Commands();

  /** Whether the text starts a `!command`. */
  get isCommand() {
    return this.getText().trimStart().startsWith('!');
  }

  override handleInput(data: string) {
    const tab = this.isShowingAutocomplete() && getKeybindings().matches(data, 'tui.input.tab');
    const before = this.getText();
    super.handleInput(data);
    const text = this.getText();
    if (tab && text !== before && /^\s*\/add-dir .*[\\/]$/.test(text)) super.handleInput(data);
  }
}
