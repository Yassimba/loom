const PI_RESERVE = 16_384;

type Provider = { id: string; models: readonly { model: string; contextWindow: number }[] };

/** The tokens to hold back, or undefined when the model has no room for the budget and keeps Pi's default. */
function reserveFor(tokens: number, contextWindow: number) {
  const reserve = Math.floor(contextWindow - tokens);
  return reserve > PI_RESERVE ? reserve : undefined;
}

export function contextLimit(tokens: number | null, contextWindow: number) {
  return tokens !== null && reserveFor(tokens, contextWindow) !== undefined ? tokens : contextWindow;
}

export function compactionFor(tokens: number | null, providers: readonly Provider[]) {
  const modelOverrides: Record<string, { reserveTokens: number }> = {};
  if (tokens !== null)
    for (const { id, models } of providers)
      for (const { model, contextWindow } of models) {
        const reserveTokens = reserveFor(tokens, contextWindow);
        if (reserveTokens !== undefined) modelOverrides[`${id}/${model}`] = { reserveTokens };
      }
  return { modelOverrides };
}
