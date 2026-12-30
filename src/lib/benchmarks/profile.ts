import { AI_MODELS_DATA, BENCHMARK_DEFINITIONS, PREVIOUS_SNAPSHOT } from './data';
import type { AIModelRecord } from './types';
import { monthlyCost } from './finder';

export function profileResults(model: AIModelRecord) {
  return Object.entries(model.benchmarks).map(([id, result]) => {
    const definition = BENCHMARK_DEFINITIONS[id];
    const scores = AI_MODELS_DATA.flatMap(m => m.benchmarks[id] ? [m.benchmarks[id].score] : []);
    const better = scores.filter(score => definition.higherIsBetter ? score > result.score : score < result.score).length;
    const tied = scores.filter(score => score === result.score).length;
    const previous = PREVIOUS_SNAPSHOT.scores[model.id]?.[id];
    const change = previous === undefined ? null : +(result.score - previous).toFixed(4);
    return { id, definition, result, rank: better + 1, tied, total: scores.length,
      fraction: (better + tied / 2) / scores.length, previous, change };
  }).sort((a, b) => a.fraction - b.fraction || b.total - a.total);
}

export function alternatives(model: AIModelRecord, test: string) {
  const score = model.benchmarks[test]?.score;
  if (score === undefined) return [];
  const direction = BENCHMARK_DEFINITIONS[test].higherIsBetter ? 1 : -1;
  const pool = AI_MODELS_DATA.filter(m => m.id !== model.id && m.benchmarks[test])
    .map(m => ({
      id: m.id, name: m.name, pricing: m.pricing, display: m.benchmarks[test].displayValue,
      difference: (m.benchmarks[test].score - score) * direction,
      cost: monthlyCost(m, 1, 0.25),
    }));
  const cost = monthlyCost(model, 1, 0.25);
  const cheaper = pool.filter(m => cost !== null && m.cost !== null && m.cost < cost)
    .sort((a,b) => b.difference - a.difference || Number(a.cost) - Number(b.cost))[0];
  const closest = pool.filter(m => m !== cheaper).sort((a,b) =>
    Math.abs(a.difference) - Math.abs(b.difference) || (a.cost ?? Infinity) - (b.cost ?? Infinity))[0];
  const best = pool.filter(m => m !== cheaper && m !== closest && m.difference > 0)
    .sort((a,b) => b.difference - a.difference)[0];
  return [
    ...(cheaper ? [{ ...cheaper, reason: 'Highest score at lower cost' }] : []),
    ...(closest ? [{ ...closest, reason: cheaper ? 'Closest remaining score' : 'Closest score' }] : []),
    ...(best ? [{ ...best, reason: 'Higher score' }] : []),
  ];
}
