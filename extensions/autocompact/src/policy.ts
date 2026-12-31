const PI_RESERVE = 16_384;

type Provider = { id: string; models: readonly { model: string; contextWindow: number }[] };

export function compactionFor(tokens: number | null, providers: readonly Provider[]) {
  const modelOverrides: Record<string, { reserveTokens: number }> = {};
  if (tokens !== null)
    for (const { id, models } of providers)
      for (const { model, contextWindow } of models) {
        const reserveTokens = Math.floor(contextWindow - tokens);
        if (reserveTokens > PI_RESERVE) modelOverrides[`${id}/${model}`] = { reserveTokens };
      }
  return { modelOverrides };
}
