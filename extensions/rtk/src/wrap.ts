const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

/**
 * Runs rtk's shorter form of `command`, or `command` itself when rtk is missing or has no shorter form. The shell
 * asks rtk, because only the shell runs on the session's machine.
 */
export function wrap(command: string): string {
  // Exit codes 0 and 3 mean that rtk printed a shorter form.
  return `__c=${quoted(command)}; __r=$(rtk rewrite "$__c" 2>/dev/null </dev/null); case $? in 0|3) ;; *) __r=$__c;; esac; eval "$__r"`;
}

export const INSTRUCTION = "rtk may shorten the output of bash commands. Put `RTK_DISABLED=1 ` before a command to get all of it.";
