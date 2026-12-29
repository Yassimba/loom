/** In every browser Pi Roam runs in, but not in TypeScript 5.9's own types. */
interface ParentNode {
  moveBefore<T extends Node>(node: T, child: Node | null): T;
}
