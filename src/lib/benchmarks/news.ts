import { AI_MODELS_DATA, BENCHMARK_DEFINITIONS } from './data';
import type { AIModelRecord } from './types';
import { alternatives } from './profile';

type Identity = Pick<AIModelRecord, 'name' | 'developer' | 'id'>;
type Pattern = { model: Identity; tokens: string[]; context?: string[] };

function tokenize(value: string) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/(\d)\.(?=\d)/g, '$1decimal')
    .replace(/\+/g, ' plus ')
    .match(/[a-z0-9]+/g) ?? [];
}

const ambiguous = /^(step 5|juice 1|toolcall fast|glimpse|extract|summarize|inkling|switchyard|command a\+|motif 3|particle-1|ember-1|hy4)$/i;

function patternsFor(model: Identity): Pattern[] {
  const names = [model.name];
  const claude = model.name.match(/^Claude (Opus|Sonnet|Haiku|Mythos|Fable) ([\d.]+)$/i);
  if (claude) names.push('Claude ' + claude[2] + ' ' + claude[1]);
  const dual = model.name.match(/^(.+) \((Gemini .+)\)$/);
  if (dual) names.push(dual[1], dual[2]);
  if (/^Qwen\d/i.test(model.name)) names.push(model.name.replace(/^Qwen/i, 'Qwen '));
  const context = ambiguous.test(model.name) ? tokenize(model.developer) : undefined;
  return names.map(name => ({model, tokens: tokenize(name), context}));
}

const index = new Map<string, Pattern[]>();
for (const model of AI_MODELS_DATA) {
  for (const pattern of patternsFor(model)) {
    const first = pattern.tokens[0];
    const group = index.get(first) ?? [];
    group.push(pattern);
    index.set(first, group);
  }
}
for (const group of index.values()) group.sort((a,b) => b.tokens.length - a.tokens.length);

function startsAt(words: string[], position: number, tokens: string[]) {
  return tokens.every((token, offset) => words[position + offset] === token);
}

function matches(words: string[], position: number, pattern: Pattern) {
  const {tokens, context} = pattern;
  if (!startsAt(words, position, tokens)) return false;
  const end = position + tokens.length;
  if (context && !startsAt(words, position - context.length, context) &&
      !(words[position-1] === 's' && startsAt(words, position - context.length - 1, context)) &&
      !(words[end] === 'by' && startsAt(words, end+1, context))) return false;
  const suffix = words[end];
  if (suffix && /^(?:pro|mini|nano|lite|turbo|ultra|preview|flash|vision|prime|plus|small|large|v?\d+decimal\d+|\d{4}|\d+b)$/.test(suffix)) return false;
  return true;
}

export function matchedModelIds(...texts: (string | null | undefined)[]) {
  const ids = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    const words = tokenize(text);
    for (let i = 0; i < words.length; i++) {
      const group = index.get(words[i]);
      if (!group) continue;
      const pattern = group.find(p => startsAt(words, i, p.tokens));
      if (!pattern) continue;
      if (matches(words, i, pattern)) ids.add(pattern.model.id);
      i += pattern.tokens.length - 1;
    }
  }
  return [...ids];
}

const priority = ['aa-intelligence', 'swe-bench-pro', 'terminal-bench', 'gpqa-diamond',
  'aa-coding-agent', 'frontiermath', 'arc-agi', 'hle', 'design-arena'];
const catalogue = new Map(AI_MODELS_DATA.map(m => [m.id, m]));
const peerCache = new Map<string, {id: string; name: string} | null>();

function peerFor(model: AIModelRecord, test: string) {
  const key = model.id + ':' + test;
  if (!peerCache.has(key)) {
    const peer = alternatives(model, test)[0];
    peerCache.set(key, peer ? {id: peer.id, name: peer.name} : null);
  }
  return peerCache.get(key);
}

export function storyModels(title: string, summary?: string | null) {
  const models = matchedModelIds(title, summary).slice(0, 3).map(id => catalogue.get(id)!);
  if (!models.length) return undefined;
  const shared = models.length > 1 ? priority.find(key => models.every(m => m.benchmarks[key])) : undefined;
  return models.map(model => {
    const test = shared ?? priority.find(key => model.benchmarks[key]);
    const { inputPerMillion, outputPerMillion } = model.pricing;
    return {
      id: model.id, name: model.name, developer: model.developer,
      input: typeof inputPerMillion === 'number' ? inputPerMillion : null,
      output: typeof outputPerMillion === 'number' ? outputPerMillion : null,
      result: test ? { test, label: BENCHMARK_DEFINITIONS[test].shortName, value: model.benchmarks[test].displayValue } : null,
      peer: test && models.length === 1 ? peerFor(model, test) : null,
    };
  });
}

export type StoryModel = NonNullable<ReturnType<typeof storyModels>>[number];
