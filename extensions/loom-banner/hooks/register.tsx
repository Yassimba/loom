import type { Register } from "claude-code";
import { LOGO, PURPLE } from "../src/logo.ts";
import { type Run, updateAvailable } from "../src/update.ts";

export const register: Register = (on) => {
  on("ui.render", { component: "Welcome" }, ($, e) => {
    const { Box, Text } = $.ui.resolve(e);
    const { version, model, plan, cwd } = e.props;
    const labels = [
      <Text key="name" bold>
        Loom
      </Text>,
      <Text key="tagline" dimColor>
        Skills, subagents and tools in one setup.
      </Text>,
      "",
      <Text key="engine" dimColor>
        Claude Code v{version}
      </Text>,
      <Text key="model" dimColor>
        {[model, plan].filter(Boolean).join(" · ")}
      </Text>,
      <Text key="cwd" dimColor>
        {cwd}
      </Text>,
    ];
    return (
      <Box flexDirection="column">
        {LOGO.map((line, row) => (
          <Text key={line} wrap="truncate-end">
            <Text color={PURPLE}>{line}</Text>
            {labels[row] ?? ""}
          </Text>
        ))}
      </Box>
    );
  });

  on("session.start", async ($, e, next) => {
    const started = await next(e);
    const run: Run = async (argv) => {
      const result = await $.process.run(argv, { timeoutMs: 4000 }).catch(() => undefined);
      return result?.exitCode === 0 ? result.stdout : undefined;
    };
    // Claude Code names the install folder after the installed commit.
    const installed = $.plugin.root.match(/[\\/]([0-9a-f]{12,40})$/)?.[1];
    if (e.isInteractive)
      void updateAvailable(installed, run).then((available) => {
        if (available)
          $.ui.toast("Loom has an update. Run `claude plugin marketplace update loom`, then `claude plugin update loom@loom`.", { timeoutMs: 12000 });
      });
    return started;
  });
};
