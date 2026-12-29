import { execFile } from 'node:child_process';

const NAME = ['--source', 'yassimba:loom', '--agent', 'loom'];

/**
 * Shows Loom among the agents of herdr, the terminal manager whose pane it runs in. Does nothing outside herdr.
 * Herdr is never waited for, and what goes wrong there stays unsaid.
 */
export function herdr({ HERDR_ENV, HERDR_PANE_ID: pane, HERDR_BIN_PATH: bin } = process.env) {
  if (HERDR_ENV !== '1' || !pane || !bin) return { report() {}, release() {} };
  let last = 0;
  let told = '';
  let sending = false;
  let next: string[] | undefined;

  function run(command: string, args: string[], done = () => {}) {
    // Herdr drops what is numbered below the last it took, also from an earlier Loom in the same pane.
    last = Math.max(last + 1, Date.now() * 1000);
    const all = ['pane', command, pane!, ...NAME, '--seq', String(last), ...args];
    execFile(bin!, all, { timeout: 2000, windowsHide: true }, done).unref();
  }
  function send() {
    if (sending || !next) return;
    const args = next;
    next = undefined;
    sending = true;
    run('report-agent', args, () => {
      sending = false;
      send();
    });
  }

  return {
    /** Tells whether the agent works, and in which session. Herdr opens that one again after a restart of its own. */
    report(busy: boolean, session?: string) {
      const resume = session
        ? ['--agent-session-id', session, '--', 'loom', '--session', session]
        : ['--', 'loom'];
      const args = ['--state', busy ? 'working' : 'idle', ...resume];
      if (told === args.join(' ')) return;
      told = args.join(' ');
      next = args;
      send();
    },
    /** Takes Loom off the list. */
    release() {
      next = undefined;
      run('release-agent', []);
    },
  };
}
