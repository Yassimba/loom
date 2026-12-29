import {
  type AutocompleteProvider,
  type Component,
  Container,
  Spacer,
  Text,
  type TUI,
} from '@earendil-works/pi-tui';
import type { Editor } from './editor.ts';
import type { Footer } from './footer.ts';
import type { Panel } from './panels/panel.ts';
import {
  type AutocompleteProviderFactory,
  ExtensionEditorComponent,
  ExtensionInputComponent,
  ExtensionSelectorComponent,
  type ExtensionUIContext,
  type ExtensionUIDialogOptions,
  getAvailableThemesWithPaths,
  getThemeByName,
  type InteractiveThemeController,
  keys,
  type SettingsManager,
  Theme,
  theme,
  ThemedText,
  type WorkingIndicatorOptions,
} from './pi.ts';

type Disposable = Component & { dispose?(): void };
type Factory<T> = (
  tui: TUI,
  theme: Theme,
  keybindings: typeof keys,
  done: (result: T) => void,
) => Disposable | Promise<Disposable>;
/** The parts of the shell an extension may reach. */
type Screen = {
  tui: TUI;
  settings: SettingsManager;
  themes: InteractiveThemeController;
  footer: Footer;
  /** The editor on screen. */
  editor(): Editor;
  /** Opens a panel, also over another one. */
  show: Panel;
  say(text: string): void;
  /** Says what went wrong in an extension. */
  broke(error: unknown): void;
  tell(title: string, text: string): void;
  thinkingLabel(label: string | undefined): void;
  toolsExpanded(expanded?: boolean): boolean;
  /** Draws again after a part of the screen changed. */
  changed(): void;
  /** Works out completions again after `complete` changed. */
  completionsChanged(): void;
  retitle(): void;
};

/** Pi shows this many lines of a widget at most. */
const WIDGET_LINES = 10;

/** The keys that leave a screen that takes none itself. */
const leaves = (data: string) => keys.matches(data, 'tui.select.cancel') || keys.matches(data, 'app.clear');
const kept = new WeakSet<Component>();

/**
 * Keeps an error in what an extension draws, or does with a key, from ending Loom. `broke` hears of it once, after the
 * frame that is being drawn.
 */
export function guard<Made extends Disposable>(made: Made, broke: (error: unknown) => void): Made {
  if (typeof made?.render !== 'function') throw Error('It has to give a component, with a render().');
  // A tool draws again with the component it made before.
  if (kept.has(made)) return made;
  kept.add(made);
  /** Shows whose component this is, when what breaks is not in the extension's own code. */
  const { stack: from } = new Error();
  let told = false;
  const tell = (thrown: unknown) => {
    if (told) return;
    told = true;
    const error = thrown instanceof Error ? thrown : Error(String(thrown));
    error.stack = `${error.stack}\n${from}`;
    setImmediate(broke, error);
  };
  const attempt = <T>(work: () => T): T | undefined => {
    try {
      const done = work();
      // Pi waits for no answer, but an extension may make any of these async.
      if (done instanceof Promise) done.catch(tell);
      return done;
    } catch (error) {
      tell(error);
    }
  };
  const { render, invalidate, handleInput, handleMouse, dispose } = made;
  made.render = (width) =>
    attempt(() => {
      const lines: unknown = render.call(made, width);
      if (Array.isArray(lines) && lines.every((each) => typeof each === 'string')) return lines;
      throw Error('render() has to return a list of lines.');
    }) ?? [];
  made.invalidate = () => attempt(() => invalidate?.call(made));
  if (handleInput) made.handleInput = (data) => attempt(() => handleInput.call(made, data));
  if (handleMouse) made.handleMouse = (event) => attempt(() => handleMouse.call(made, event));
  if (dispose) made.dispose = () => attempt(() => dispose.call(made));
  return made;
}

/** Completes with `without` where the provider of an extension breaks, which the editor would not survive. */
function guarded(
  provider: AutocompleteProvider,
  without: AutocompleteProvider,
  broke: (error: unknown) => void,
): AutocompleteProvider {
  return {
    ...provider,
    async getSuggestions(...typed) {
      try {
        return await provider.getSuggestions(...typed);
      } catch (error) {
        broke(error);
        return without.getSuggestions(...typed);
      }
    },
    applyCompletion(...chosen) {
      try {
        const filled = provider.applyCompletion(...chosen);
        if (Array.isArray(filled?.lines)) return filled;
        throw Error('applyCompletion() has to return the lines.');
      } catch (error) {
        broke(error);
        return without.applyCompletion(...chosen);
      }
    },
    shouldTriggerFileCompletion(...at) {
      try {
        return provider.shouldTriggerFileCompletion?.(...at) ?? true;
      } catch (error) {
        broke(error);
        return false;
      }
    },
  };
}

/** What Pi's `ctx.ui` does, on Loom's screen. */
export function extensionUI(screen: Screen) {
  const { tui, footer, changed } = screen;
  const widgets = new Map<string, { component: Disposable; below: boolean }>();
  const listeners = new Set<() => void>();
  /** Closes every dialog an extension has open. */
  const open = new Set<() => void>();
  let completers: AutocompleteProviderFactory[] = [];
  let header: Disposable | undefined;
  let foot: Disposable | undefined;
  const say = screen.broke;
  const working: { message?: string; visible: boolean; indicator?: WorkingIndicatorOptions } = {
    visible: true,
  };

  function ask<T>(
    make: (tui: TUI, finish: (answer?: T) => void) => Disposable,
    { signal }: Pick<ExtensionUIDialogOptions, 'signal'> = {},
  ): Promise<T | undefined> {
    if (signal?.aborted) return Promise.resolve(undefined);
    let component: Disposable | undefined;
    let close!: () => void;
    let cancel!: () => void;
    let gone = false;
    return screen
      .show<T>((tui, finish) => {
        close = () => {
          // Its extension is gone, so nobody waits for an answer anymore.
          gone = true;
          finish();
        };
        cancel = () => finish();
        open.add(close);
        signal?.addEventListener('abort', cancel, { once: true });
        return (component = make(tui, finish));
      })
      .finally(() => {
        open.delete(close);
        signal?.removeEventListener('abort', cancel);
        component?.dispose?.();
      })
      .then((answer) => (gone ? new Promise<never>(() => {}) : answer));
  }
  const select = (title: string, options: string[], opts?: ExtensionUIDialogOptions) =>
    ask<string>(
      (tui, finish) =>
        new ExtensionSelectorComponent(String(title), options.map(String), finish, () => finish(), {
          tui,
          timeout: opts?.timeout,
        }),
      opts,
    );

  function widget(content: string[]) {
    const lines = new Container();
    for (const text of content.slice(0, WIDGET_LINES)) lines.addChild(new Text(String(text), 1, 0));
    if (content.length > WIDGET_LINES)
      lines.addChild(new ThemedText(() => theme.fg('muted', '... (widget truncated)'), 1, 0));
    return lines;
  }

  /** Closes what extensions have open, without an answer. */
  const closeScreens = () => [...open].forEach((close) => close());

  const context: ExtensionUIContext = {
    select,
    confirm: async (title, message, opts) =>
      (await select(`${title}\n${message}`, ['Yes', 'No'], opts)) === 'Yes',
    input: (title, placeholder, opts) =>
      ask<string>(
        (tui, finish) =>
          new ExtensionInputComponent(title, placeholder, finish, () => finish(), {
            tui,
            timeout: opts?.timeout,
          }),
        opts,
      ),
    editor: (title, prefill) =>
      ask<string>(
        (tui, finish) =>
          new ExtensionEditorComponent(
            tui,
            keys,
            title,
            prefill,
            finish,
            () => finish(),
            undefined,
            screen.settings.getExternalEditorCommand(),
          ),
      ),
    async custom<T>(factory: Factory<T>, options?: Parameters<ExtensionUIContext['custom']>[1]): Promise<T> {
      let failed: { error: unknown } | undefined;
      if (!options?.overlay) {
        const slot = new Container();
        let inner: Disposable | undefined;
        const answer = await ask<T>((tui, finish) => {
          const fail = (error: unknown) => {
            failed = { error };
            finish();
          };
          // The component may still be loading what it draws.
          (async () => factory(tui, theme, keys, finish))()
            .then((made) => {
              inner = guard(made, fail);
              slot.addChild(inner);
              if ('focused' in inner) inner.focused = true;
              tui.requestRender();
            })
            .catch(fail);
          return {
            render: (width) => slot.render(width),
            invalidate: () => slot.invalidate(),
            handleInput(data) {
              if (inner?.handleInput) inner.handleInput(data);
              else if (leaves(data)) finish();
            },
            dispose: () => inner?.dispose?.(),
          };
        });
        if (failed) throw failed.error;
        return answer as T;
      }
      const { promise, resolve, reject } = Promise.withResolvers<T>();
      let close = () => {};
      let closed = false;
      const done = (answer: T) => {
        closed = true;
        close();
        resolve(answer);
      };
      const fail = (error: unknown) => {
        closed = true;
        close();
        reject(error);
      };
      const component = guard(await factory(tui, theme, keys, done), fail);
      component.handleInput ??= (data) => {
        if (leaves(data)) done(undefined as T);
      };
      if (closed) return promise;
      const { overlayOptions } = options;
      const place = typeof overlayOptions === 'function' ? overlayOptions() : overlayOptions;
      const visible = place?.visible;
      const overlay = tui.showOverlay(component, {
        ...place,
        ...(visible && {
          visible(...size) {
            try {
              return visible(...size);
            } catch (error) {
              setImmediate(fail, error);
              return false;
            }
          },
        }),
      });
      close = () => {
        open.delete(close);
        overlay.hide();
        component.dispose?.();
        changed();
      };
      open.add(close);
      try {
        options.onHandle?.(overlay);
      } catch (error) {
        fail(error);
      }
      return promise;
    },
    notify(text, type = 'info') {
      const message = String(text);
      const kind = { info: '', warning: 'Warning', error: 'Error' }[type];
      if (message.includes('\n')) screen.tell(kind || 'Notice', message);
      else screen.say(kind ? `${kind}: ${message}` : message);
    },
    onTerminalInput(handler) {
      let told = false;
      const stop = tui.addInputListener((data) => {
        try {
          return handler(data);
        } catch (error) {
          if (!told) say(error);
          told = true;
        }
      });
      listeners.add(stop);
      return () => {
        listeners.delete(stop);
        stop();
      };
    },
    setStatus(key, text) {
      footer.status(key, text === undefined ? undefined : String(text));
      changed();
    },
    setWorkingMessage(message) {
      working.message = message === undefined ? undefined : String(message);
      changed();
    },
    setWorkingVisible(visible) {
      working.visible = visible;
      changed();
    },
    setWorkingIndicator(options) {
      const frames: unknown = options?.frames ?? [];
      if (!Array.isArray(frames) || !frames.every((each) => typeof each === 'string'))
        throw Error('The frames of a working indicator have to be a list of texts.');
      working.indicator = options;
      changed();
    },
    setHiddenThinkingLabel: screen.thinkingLabel,
    setWidget(key: string, content: unknown, options?: { placement?: string }) {
      widgets.get(key)?.component.dispose?.();
      widgets.delete(key);
      if (content !== undefined)
        widgets.set(key, {
          component: Array.isArray(content)
            ? widget(content)
            : guard((content as (tui: TUI, theme: Theme) => Disposable)(tui, theme), say),
          below: options?.placement === 'belowEditor',
        });
      changed();
    },
    setHeader(factory) {
      header?.dispose?.();
      header = factory && guard(factory(tui, theme), say);
      changed();
    },
    setFooter(factory) {
      foot?.dispose?.();
      foot = factory && guard(factory(tui, theme, footer.data), say);
      changed();
    },
    setTitle: (title) => tui.terminal.setTitle(title),
    pasteToEditor(text) {
      screen.editor().handleInput(`\x1b[200~${text}\x1b[201~`);
      tui.requestRender();
    },
    setEditorText(text) {
      screen.editor().setText(text);
      tui.requestRender();
    },
    getEditorText: () => screen.editor().getExpandedText(),
    addAutocompleteProvider(factory) {
      completers.push(factory);
      screen.completionsChanged();
    },
    setEditorComponent(factory) {
      if (factory) throw Error('loom keeps its own editor: ctx.ui.setEditorComponent does not work here.');
    },
    getEditorComponent: () => undefined,
    get theme() {
      return theme;
    },
    getAllThemes: getAvailableThemesWithPaths,
    getTheme: getThemeByName,
    setTheme(chosen) {
      if (typeof chosen !== 'string') return screen.themes.setThemeInstance(chosen);
      const result = screen.themes.setThemeName(chosen);
      if (result.success && screen.settings.getTheme() !== chosen) screen.settings.setTheme(chosen);
      return result;
    },
    getToolsExpanded: () => screen.toolsExpanded(),
    setToolsExpanded: (expanded) => void screen.toolsExpanded(expanded),
  };

  const placed = (below: boolean) => {
    const shown = [...widgets.values()].filter((each) => each.below === below);
    return shown.length && !below
      ? [new Spacer(1), ...shown.map(({ component }) => component)]
      : shown.map(({ component }) => component);
  };
  return {
    context,
    working,
    /** What an extension draws instead of Loom's own header or footer. */
    header: () => header,
    footer: () => foot,
    above: () => placed(false),
    below: () => placed(true),
    /** Adds what extensions complete to what Loom does. */
    complete: (own: AutocompleteProvider) =>
      completers.reduce((provider, wrap) => {
        try {
          return guarded(wrap(provider), provider, say);
        } catch (error) {
          say(error);
          return provider;
        }
      }, own),
    closeScreens,
    /** Takes everything extensions put on screen away again. */
    reset() {
      closeScreens();
      for (const stop of listeners) stop();
      listeners.clear();
      for (const { component } of widgets.values()) component.dispose?.();
      widgets.clear();
      header?.dispose?.();
      foot?.dispose?.();
      header = foot = undefined;
      footer.clearStatus();
      completers = [];
      Object.assign(working, { message: undefined, visible: true, indicator: undefined });
      screen.thinkingLabel(undefined);
      screen.completionsChanged();
      screen.retitle();
      changed();
    },
  };
}
