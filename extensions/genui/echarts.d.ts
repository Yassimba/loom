export type EChart = {
  setOption(option: object, how: { replaceMerge: readonly string[] }): void;
  on(event: "click", act: (event: { readonly data?: unknown }) => void): void;
  resize(): void;
  dispose(): void;
};
export type ECharts = { init(host: HTMLElement, theme: null, options: { renderer: "svg" }): EChart };
declare global {
  var loomGenuiECharts: ECharts | undefined;
}
