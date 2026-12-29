// What we use of the script that build-echarts.mjs makes. ECharts' own types are in a package we don't install.
export type Shape = {
  readonly type: "rect" | "line" | "group";
  readonly shape?: Readonly<Record<string, number>>;
  readonly style?: Readonly<Record<string, string | number>>;
  readonly silent?: true;
  readonly children?: readonly Shape[];
  readonly emphasis?: { readonly style: Readonly<Record<string, string | number>> };
};
export type DrawApi = { value(dimension: number): number; coord(point: readonly number[]): number[]; size(span: readonly number[]): number[] };
export type EChart = { setOption(option: object): void; resize(): void; dispose(): void };
export type ECharts = { init(host: HTMLElement, theme: null, options: { renderer: "svg" }): EChart };
declare global {
  var loomECharts: ECharts | undefined;
}
