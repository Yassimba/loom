import type { ComponentType, ReactNode } from "react";
import type { CardState } from "./answer.ts";
import type { JsonSchema } from "./schema.ts";

type Schemas = { readonly properties: Record<string, unknown>; readonly $defs: Record<string, JsonSchema> };
export type OpenUiComponent = {
  readonly component: ComponentType<{ readonly props: Record<string, unknown> }>;
  readonly props: { readonly shape: Record<string, unknown> };
};
export type Library = { readonly components: Readonly<Record<string, OpenUiComponent>>; readonly toJSONSchema: () => Schemas };
export type OpenUi = {
  readonly library: Library;
  readonly reactive: <S extends object>(schema: S) => S;
  readonly ThemeProvider: ComponentType<{ mode: "dark" | "light"; lightTheme: object; darkTheme: object; children: ReactNode }>;
  readonly Renderer: ComponentType<{
    response: string;
    library: Library;
    initialState?: Record<string, unknown>;
    onAction: (event: { type?: string; params: Record<string, unknown>; humanFriendlyMessage: string }) => void;
    onParseResult: (result: { readonly stateDeclarations: CardState } | null) => void;
    onStateUpdate: (state: CardState) => void;
    onError: (errors: readonly { source: string; code: string; severity?: string; message: string }[]) => void;
  }>;
  readonly useStateField: (name: string, value: unknown) => { readonly value: unknown; readonly setValue: (value: unknown) => void };
};

declare global {
  var loomGenui: { host?: Record<string, unknown>; openui?: OpenUi } | undefined;
}
