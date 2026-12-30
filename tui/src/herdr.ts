import { execFile } from 'node:child_process';

const NAME = ['--source', 'yassimba:loom', '--agent', 'loom'];

export function herdr({ HERDR_ENV, HERDR_PANE_ID: pane, HERDR_BIN_PATH: bin } = process.env) {
  if (HERDR_ENV !== '1' || !pane || !bin) return { report() {}, release() {} };
  let last = 0;
  let told = '';
  let sending = false;
  let next: string[] | undefined;

  function run(command: string, args: string[], done = () => {}) {
    // Herdr ignores a number lower than the last one, even from an earlier Loom in the same pane. The clock
    // keeps it rising.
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
    release() {
      next = undefined;
      run('release-agent', []);
    },
  };
}
