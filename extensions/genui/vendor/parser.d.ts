// Written by build-openui.mjs.
type Problem = { readonly code: string; readonly component: string; readonly path: string; readonly message: string; readonly statementId?: string };
type Parsed = {
  readonly root: unknown;
  readonly rootExpression?: unknown;
  readonly meta: { readonly incomplete: boolean; readonly unresolved: readonly string[]; readonly errors: readonly Problem[] };
};
export declare function createParser(schema: object, root?: string): { parse(card: string): Parsed };
