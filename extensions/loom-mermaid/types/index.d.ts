export type ArrivingFence = string | null;

declare module "claude-code" {
  interface PluginState {
    "loom-mermaid": { arriving: ArrivingFence };
  }
}
