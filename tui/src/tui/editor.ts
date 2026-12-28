import { CustomEditor } from '@earendil-works/pi-coding-agent';
import { getKeybindings } from '@earendil-works/pi-tui';

/** Pi's editor, where Tab on a folder suggested for `/add-dir` shows the folders inside it. */
export class Editor extends CustomEditor {
  override handleInput(data: string) {
    const tab = this.isShowingAutocomplete() && getKeybindings().matches(data, 'tui.input.tab');
    const before = this.getText();
    super.handleInput(data);
    const text = this.getText();
    if (tab && text !== before && /^\s*\/add-dir .*[\\/]$/.test(text)) super.handleInput(data);
  }
}
