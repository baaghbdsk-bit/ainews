import type { AIModelRecord } from './types';

export function monthlyCost(model: Pick<AIModelRecord, 'pricing'>, input: number, output: number) {
  const { inputPerMillion: prompt, outputPerMillion: reply } = model.pricing;
  if (typeof prompt !== 'number' || typeof reply !== 'number' ||
      ![prompt, reply, input, output].every(n => Number.isFinite(n) && n >= 0)) return null;
  return Math.round((prompt * input + reply * output) * 1e8) / 1e8;
}

export function shortlist(models: AIModelRecord[], test: string, prior: Record<string, Record<string, number>>,
  options: { input: number; output: number; budget: number | null; open: boolean; gains: boolean }) {
  const { input, output, budget, open, gains } = options;
  if (![input, output].every(n => Number.isFinite(n) && n >= 0) || input + output === 0 ||
      (budget !== null && (!Number.isFinite(budget) || budget < 0))) return [];
  return models.flatMap(model => {
    const result = model.benchmarks[test];
    if (!result || (open && !model.specs.isOpenWeights)) return [];
    const cost = monthlyCost(model, input, output);
    if (budget !== null && (cost === null || cost > budget)) return [];
    const old = prior[model.id]?.[test];
    const delta = old === undefined ? null : +(result.score - old).toFixed(4);
    if (gains && (delta === null || delta <= 0)) return [];
    return [{ model, result, cost, delta }];
  }).sort((a, b) => (gains ? (b.delta ?? 0) - (a.delta ?? 0) : 0) ||
    b.result.score - a.result.score || (a.cost ?? Infinity) - (b.cost ?? Infinity));
}
