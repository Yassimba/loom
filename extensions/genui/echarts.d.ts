export type Pointed = {
  readonly componentType?: string;
  readonly seriesType?: string | null;
  readonly name?: string;
  readonly seriesName?: string;
  readonly value?: unknown;
  readonly dataType?: string;
  readonly data?: unknown;
  readonly event?: { readonly event?: Event };
};
export type EChart = {
  setOption(option: object, how: { replaceMerge: readonly string[] }): void;
  on(event: "click", act: (event: { readonly data?: unknown }) => void): void;
  on(event: "mousemove" | "mouseout", act: (event: Pointed) => void): void;
  resize(): void;
  dispose(): void;
};
export type ECharts = { init(host: HTMLElement, theme: null, options: { renderer: "svg" }): EChart };
declare global {
  var loomGenuiECharts: ECharts | undefined;
}
