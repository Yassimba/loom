const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

/**
 * The command that asks rtk for a shorter form of `command` and runs that, or `command` itself when rtk is missing or
 * has none. The shell asks, not the plugin: only the shell runs on the session's machine.
 */
export function wrap(command: string): string {
  // `rtk rewrite` exits with 0 or 3 when it printed a form to use.
  return `__c=${quoted(command)}; __r=$(rtk rewrite "$__c" 2>/dev/null </dev/null); case $? in 0|3) ;; *) __r=$__c;; esac; eval "$__r"`;
}

export const INSTRUCTION = "rtk may shorten the output of bash commands. Put `RTK_DISABLED=1 ` before a command to get all of it.";
