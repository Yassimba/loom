import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { transformMermaid } from "./src/markdown.ts";
import { GUIDANCE } from "./src/shared.ts";

export default function (pi: ExtensionAPI): void {
  pi.registerMarkdownTransformer((markdown, context) => {
    if (context.messageType === "assistant-thinking") return markdown;
    return transformMermaid(markdown, context.availableWidth, context.isStreaming === true);
  });
  pi.on("before_agent_start", (event) => ({ systemPrompt: `${event.systemPrompt}\n\n${GUIDANCE}` }));
}
