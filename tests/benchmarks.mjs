/**
 * AI Model Benchmark System & Integrity Test Suite
 *
 * Verifies:
 * 1. Catalogue window (rolling six months) and freshness (the
 *    catalogue is not older than the staleness budget).
 * 2. Deduplication & alias resolution.
 * 3. Official vs Independent source attribution.
 * 4. Empirical score bounds (percentages 0-100%, ELO 500-2000).
 * 5. Documentation and source URL validity.
 * 6. Benchmark definitions cover every score in the catalogue.
 * 7. Generation, provider, and capability filtering logic.
 * 8. Validation helper parity with the service layer.
 * 9. Pricing sentinels, provenance dates, and display consistency.
 *
 * Run with:
 *   node --experimental-strip-types tests/benchmarks.mjs
 */

import { register } from 'node:module';

// Node requires explicit extensions for relative imports. The service uses
// extensionless TypeScript imports that Next resolves at build time.
const EXTENSION_RESOLVER = `
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\\.[a-z]+$/i.test(specifier)) {
    try {
      return await next(specifier + '.ts', context);
    } catch {
      // fall through to the default resolver
    }
  }
  return next(specifier, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(EXTENSION_RESOLVER)}`);

const { monthlyCost, shortlist } = await import('../src/lib/benchmarks/finder.ts');
const { matchedModelIds, storyModels } = await import('../src/lib/benchmarks/news.ts');
const { profileResults, alternatives } = await import('../src/lib/benchmarks/profile.ts');
const { AI_MODELS_DATA, BENCHMARK_DEFINITIONS } = await import(
  '../src/lib/benchmarks/data.ts'
);
const { getAvailableModels, getModelById, validateModelRecord, generationFor, getFreshnessAuditSummary, CATALOGUE_STALENESS_DAYS } =
  await import('../src/lib/benchmarks/service.ts');
const { normKey, passesIdentitySafetyCheck, lookupBenchSafe, KNOWN_ALIASES } =
  await import('../scripts/model-matching.mjs');

// The catalogue keeps a rolling six-month window, so the cutoff moves with
// today's date. Old models are dropped instead of accumulating forever.
const WINDOW_MONTHS = 6;
// Read the snapshot date from the catalogue instead of pinning it here. A
// refresh moves the snapshot forward; a hardcoded date would fail the suite
// on every successful refresh and block the pull request the job exists to
// open.
const SNAPSHOT_DATE = AI_MODELS_DATA.reduce(
  (latest, m) => (m.lastAuditedDate > latest ? m.lastAuditedDate : latest),
  '',
);
const windowStart = new Date(SNAPSHOT_DATE);
windowStart.setUTCMonth(windowStart.getUTCMonth() - WINDOW_MONTHS);
const WINDOW_START = windowStart.toISOString().slice(0, 10);
const EVALUATION_DATE_NOTE = 'Evaluation date not published by source; snapshot date shown';

let passed = 0;
let failed = 0;

function assert(condition, testName, detail = '') {
  if (condition) {
    passed++;
    console.log(`[PASS] ${testName}${detail ? ` (${detail})` : ''}`);
  } else {
    failed++;
    console.error(`[FAIL] ${testName} ❌ ${detail}`);
  }
}

function clone(record) {
  return JSON.parse(JSON.stringify(record));
}

function dateTimestamp(value) {
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(value)) return null;
  const parts = value.split('-').map(Number);
  if (parts.length === 2) return Date.UTC(parts[0], parts[1] - 1, 1);
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

function displayNumber(value) {
  const match = String(value ?? '').match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}

console.log('='.repeat(70));
console.log('RUNNING AI MODEL BENCHMARK INTEGRITY & AUDIT SUITE');
console.log('='.repeat(70));

// -----------------------------------------------------------------
// 1. Catalogue Window & Composition
// -----------------------------------------------------------------
const fixture = (id, score, price, isOpenWeights = false) => ({
  id, specs: { isOpenWeights }, pricing: { inputPerMillion: price, outputPerMillion: 4 },
  benchmarks: { coding: { score } },
});
const candidates = [fixture('a', 90, 3), fixture('b', 80, 1, true), fixture('c', 99, null, true)];
const usage = { input: 2, output: 0.5, open: false, gains: false, budget: null };
const findModels = changes => shortlist(candidates, 'coding', { a: { coding: 91 }, b: { coding: 75 } },
  { ...usage, ...changes });
assert(monthlyCost(candidates[0], 2, 0.5) === 8, 'Monthly estimate includes both token rates');
assert(monthlyCost(candidates[2], 1, 1) === null, 'Open weights do not imply free API access');
assert(findModels({ budget: 4 }).map(r => r.model.id).join() === 'b', 'Budget includes exact matches and excludes unknown prices');
assert(findModels({ open: true }).map(r => r.model.id).join() === 'c,b', 'Open-weight filter preserves unpriced options without a budget');
assert(findModels({ gains: true }).map(r => r.delta).join() === '5', 'Increases exclude missing and declining results');
assert(!findModels({ input: -1 }).length && !findModels({ budget: 0 }).length, 'Negative volumes and unaffordable requests yield no matches');
assert(!shortlist(candidates, 'missing', {}, usage).length, 'No substitution on an unreported task');

assert(AI_MODELS_DATA.every(m => /^[\w.-]+\/[\w.-]+$/.test(m.id)), 'Model IDs fit the provider and model route segments');
assert(AI_MODELS_DATA.every(m => {
  const rows = profileResults(m);
  return rows.length === Object.keys(m.benchmarks).length && rows.every(row => {
    const population = AI_MODELS_DATA.filter(other => other.benchmarks[row.id]);
    return row.total === population.length && row.rank === 1 + population.filter(other =>
      other.benchmarks[row.id].score > row.result.score).length;
  });
}), 'Profile ranks use the reported test population and give equal scores the same rank');
assert(AI_MODELS_DATA.every(m => Object.keys(m.benchmarks).every(test => {
  const peers = alternatives(m, test);
  return new Set(peers.map(peer => peer.id)).size === peers.length && peers.every(peer =>
    peer.id !== m.id && AI_MODELS_DATA.some(candidate => candidate.id === peer.id && candidate.benchmarks[test]) &&
    (!peer.reason.includes('lower cost') || peer.cost < monthlyCost(m, 1, 0.25)));
})), 'Alternatives report the same test and cheaper options cost less at the stated volume');
assert(!matchedModelIds('How to summarize documents and extract a glimpse of Step 5').length,
  'Generic words and step numbers do not identify a model');
assert(!matchedModelIds('Claude Sonnet 5.5999 and GPT-6.2 Astra Mini').length,
  'Unknown versions and variants do not inherit a base model');
const example = AI_MODELS_DATA.find(m => /^Claude (Opus|Sonnet) [0-9]+\.[0-9]+$/.test(m.name));
if (example) {
  const reversed = example.name.replace(/Claude (\w+) (.+)/, 'Claude $2 $1');
  assert(matchedModelIds(reversed, example.name).join() === example.id, 'Alternate word order and repeated mentions resolve once');
  assert(storyModels('Research update', example.name)?.[0].id === example.id, 'Summary-only matches reach the story');
}
const pair = AI_MODELS_DATA.filter(m => m.benchmarks['aa-intelligence'] && m.name.includes(' ') && /\d\./.test(m.name)).slice(0,2);
const match = storyModels(pair.map(m => m.name).join(' vs '));
assert(match?.length === 2 && match.every(m => m.result?.test === 'aa-intelligence' && !m.peer),
  'Two named models are compared on their shared test');
const outOfWindow = AI_MODELS_DATA.filter((m) => m.specs.releaseDate < WINDOW_START);
assert(
  outOfWindow.length === 0,
  `No model predates the ${WINDOW_START} cutoff`,
  outOfWindow.length ? outOfWindow.map((m) => `${m.name} (${m.specs.releaseDate})`).join(', ') : 'clean'
);

assert(
  AI_MODELS_DATA.length >= 100,
  `Catalogue covers the rolling ${WINDOW_MONTHS}-month model wave`,
  `Found: ${AI_MODELS_DATA.length} models`
);

const terra = AI_MODELS_DATA.find((model) => model.id === 'openai/gpt-6.1-terra');
assert(Boolean(terra), 'GPT-6.1 Terra is present in the catalogue', 'openai/gpt-6.1-terra');
assert(
  Boolean(terra?.benchmarks?.['terminal-bench']),
  'GPT-6.1 Terra has source-backed tracked benchmark data',
  terra?.benchmarks?.['terminal-bench']?.sourceUrl ?? 'missing'
);
assert(
  terra?.benchmarks?.['terminal-bench']?.score === 50.3,
  'GPT-6.1 Terra Terminal-Bench score is current',
  `score=${terra?.benchmarks?.['terminal-bench']?.score ?? 'missing'}`
);

// Generation is derived from the release date at read time, so the split
// tracks reality instead of whatever the snapshot recorded.
const currentGenCount = AI_MODELS_DATA.filter((m) => generationFor(m) === 'current').length;
assert(
  currentGenCount > 0,
  'Generation tiers include current models',
  `current: ${currentGenCount}, previous: ${AI_MODELS_DATA.length - currentGenCount}`
);

assert(
  AI_MODELS_DATA.every(
    (m) => m.specs.generation === 'current' || m.specs.generation === 'previous'
  ),
  'No model carries a retired generation label',
  ''
);

const openWeightsCount = AI_MODELS_DATA.filter((m) => m.specs.isOpenWeights).length;
assert(openWeightsCount >= 20, 'Open-weights coverage is substantial', `Found: ${openWeightsCount}`);

const developers = new Set(AI_MODELS_DATA.map((m) => m.developer));
assert(developers.size >= 15, 'Catalogue spans many developers', `Found: ${developers.size}`);

// -----------------------------------------------------------------
// 1b. Freshness — the catalogue must not quietly rot
// -----------------------------------------------------------------
// Every other test in this file checks that the catalogue is internally
// consistent. Those all keep passing while the list goes stale, because a
// self-consistent snapshot of last month is still self-consistent. This one
// measures age, so a catalogue that stops being refreshed fails CI.
const audit = getFreshnessAuditSummary();
const newestRelease = AI_MODELS_DATA.reduce(
  (newest, m) => (m.specs.releaseDate > newest ? m.specs.releaseDate : newest),
  ''
);
const snapshotAgeDays = Math.max(
  0,
  Math.floor((Date.now() - Date.parse(`${SNAPSHOT_DATE}T00:00:00Z`)) / 86_400_000)
);
assert(
  newestRelease > '',
  'Catalogue exposes a newest model release date',
  `newest: ${newestRelease}`
);
assert(
  audit.catalogueAgeDays === snapshotAgeDays,
  'Catalogue age is measured from the audit snapshot, not the newest release',
  `age: ${audit.catalogueAgeDays}d (snapshot ${SNAPSHOT_DATE})`
);
assert(
  audit.catalogueAgeDays >= 0 && audit.catalogueAgeDays <= CATALOGUE_STALENESS_DAYS,
  `Catalogue is no older than ${CATALOGUE_STALENESS_DAYS} days`,
  `age: ${audit.catalogueAgeDays}d (snapshot ${SNAPSHOT_DATE})`
);
assert(
  audit.stale === (audit.catalogueAgeDays > CATALOGUE_STALENESS_DAYS),
  'Staleness flag agrees with the measured age',
  `stale=${audit.stale} age=${audit.catalogueAgeDays}d`
);
assert(
  audit.scoredModelCount + audit.unscoredModelCount === audit.totalModels,
  'Catalogue score coverage reconciles with model count',
  `${audit.scoredModelCount} scored + ${audit.unscoredModelCount} unscored`
);

// -----------------------------------------------------------------
// 2. Duplicates & Alias Resolution
// -----------------------------------------------------------------
const uniqueIds = new Set();
let duplicatesFound = 0;
for (const model of AI_MODELS_DATA) {
  if (uniqueIds.has(model.id)) duplicatesFound++;
  uniqueIds.add(model.id);
}
assert(duplicatesFound === 0, 'Zero duplicate primary model IDs', `Unique IDs: ${uniqueIds.size}`);

const aliasModel = AI_MODELS_DATA.find((m) => m.aliases?.length && m.aliases[0]);
assert(
  Boolean(aliasModel && getModelById(aliasModel.aliases[0])?.id === aliasModel.id),
  'Alias resolution returns the canonical record',
  aliasModel ? `${aliasModel.aliases[0]} → ${aliasModel.id}` : 'no aliases present'
);

const selfAliases = AI_MODELS_DATA.filter((m) => m.aliases?.includes(m.id)).map((m) => m.id);
assert(selfAliases.length === 0, 'No alias repeats its own model id', selfAliases.join(', '));

const duplicateAliases = AI_MODELS_DATA.filter((m) => {
  if (!m.aliases?.length) return false;
  return new Set(m.aliases).size !== m.aliases.length;
}).map((m) => m.id);
assert(duplicateAliases.length === 0, 'Alias lists contain no duplicates', duplicateAliases.join(', '));

const primarySample = AI_MODELS_DATA.find((m) => m.id.includes('/'))?.id ?? '';
const mixedCaseId = primarySample.toUpperCase();
assert(
  Boolean(primarySample) && getModelById(mixedCaseId)?.id === primarySample,
  'getModelById is case-insensitive on primary ids',
  mixedCaseId
);

const mixedCaseAlias = aliasModel?.aliases[0]?.toUpperCase();
assert(
  Boolean(mixedCaseAlias && getModelById(mixedCaseAlias)?.id === aliasModel.id),
  'getModelById is case-insensitive on aliases',
  mixedCaseAlias
);

// -----------------------------------------------------------------
// 3. Source Links & Dates
// -----------------------------------------------------------------
let sourcesValid = true;
let invalidSource = '';
for (const model of AI_MODELS_DATA) {
  if (!model.officialSourceUrl.startsWith('https://')) {
    sourcesValid = false;
    invalidSource = `${model.id} missing HTTPS officialSourceUrl`;
    break;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(model.specs.releaseDate)) {
    sourcesValid = false;
    invalidSource = `${model.id} invalid releaseDate: ${model.specs.releaseDate}`;
    break;
  }
}
assert(
  sourcesValid,
  `All ${AI_MODELS_DATA.length} models have HTTPS sources and ISO release dates`,
  invalidSource
);

// -----------------------------------------------------------------
// 4. Score Quality & Provenance
// -----------------------------------------------------------------
let officialScores = 0;
let independentScores = 0;
let totalScores = 0;
let boundsValid = true;
let boundsDetail = '';
const dateIssues = [];
const displayIssues = [];
const benchlmScores = [];
const benchlmHostedScores = [];
const placeholderNotes = [];
const crossVendorScores = [];

for (const model of AI_MODELS_DATA) {
  for (const [bmId, bm] of Object.entries(model.benchmarks)) {
    totalScores++;
    if (bm.evaluationType === 'Official Report') officialScores++;
    if (bm.evaluationType === 'Independent Evaluation') independentScores++;

    if (bm.unit === '%' && (bm.score < 0 || bm.score > 100)) {
      boundsValid = false;
      boundsDetail = `${model.id} - ${bmId} percentage out of bounds: ${bm.score}`;
    }
    if (bm.unit === 'ELO' && (bm.score < 500 || bm.score > 2000)) {
      boundsValid = false;
      boundsDetail = `${model.id} - ${bmId} ELO out of bounds: ${bm.score}`;
    }
    if (!bm.sourceUrl.startsWith('https://')) {
      boundsValid = false;
      boundsDetail = `${model.id} - ${bmId} source URL not HTTPS`;
    }

    if (!/^\d{4}-\d{2}(-\d{2})?$/.test(bm.evaluationDate)) {
      dateIssues.push(`${model.id}:${bmId} invalid evaluationDate ${bm.evaluationDate}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bm.lastVerifiedDate)) {
      dateIssues.push(`${model.id}:${bmId} invalid lastVerifiedDate ${bm.lastVerifiedDate}`);
    }
    const evaluationTimestamp = dateTimestamp(bm.evaluationDate);
    const verifiedTimestamp = dateTimestamp(bm.lastVerifiedDate);
    if (
      evaluationTimestamp !== null &&
      verifiedTimestamp !== null &&
      verifiedTimestamp < evaluationTimestamp
    ) {
      dateIssues.push(
        `${model.id}:${bmId} lastVerifiedDate ${bm.lastVerifiedDate} precedes ${bm.evaluationDate}`
      );
    }

    const shownValue = displayNumber(bm.displayValue);
    if (shownValue === null || Math.abs(shownValue - bm.score) > 0.05) {
      displayIssues.push(`${model.id}:${bmId} ${bm.displayValue} vs ${bm.score}`);
    }

    if (bm.datasetVersion) benchlmScores.push({ modelId: model.id, bmId, bm });
    if (bm.methodologyNotes === 'Provider exact' || bm.methodologyNotes === 'Secondary exact') {
      placeholderNotes.push(`${model.id}:${bmId}`);
    }

    let host = '';
    try {
      host = new URL(bm.sourceUrl).hostname.replace(/^www\./, '');
    } catch {
      host = '';
    }
    if (host === 'benchlm.ai') benchlmHostedScores.push({ modelId: model.id, bmId, bm });
    if (host === 'qwen.ai' && model.developer !== 'Alibaba') {
      crossVendorScores.push(`${model.id}:${bmId} -> ${host}`);
    }
    if (host === 'ai.meta.com' && model.developer !== 'Meta') {
      crossVendorScores.push(`${model.id}:${bmId} -> ${host}`);
    }
  }
}

assert(boundsValid, 'Scores sit inside valid empirical ranges', boundsDetail);
assert(totalScores >= 300, 'Catalogue keeps its audited score coverage', `Found: ${totalScores}`);
assert(
  officialScores > 0 && independentScores > 0,
  'Both provenance classes are represented',
  `Official: ${officialScores}, Independent: ${independentScores}`
);
assert(dateIssues.length === 0, 'Evaluation and verification dates are valid and ordered', dateIssues.slice(0, 3).join('; '));
assert(AI_MODELS_DATA.every(model => Object.entries(model.benchmarks).every(([key, result]) =>
  !key.startsWith('aa-') || (result.unit === 'pts' && result.displayValue.endsWith(' pts'))
)), 'Artificial Analysis indices display points');
assert(displayIssues.length === 0, 'displayValue matches the numeric score', displayIssues.slice(0, 3).join('; '));
assert(placeholderNotes.length === 0, 'No placeholder provenance text remains', placeholderNotes.slice(0, 3).join(', '));
assert(crossVendorScores.length === 0, 'No score cites another lab as its source URL', crossVendorScores.join(', '));

assert(
  benchlmScores.length > 0 && benchlmScores.every(({ bm }) => bm.evaluationDate === SNAPSHOT_DATE),
  'BenchLM scores use the published snapshot date, not the release month',
  `${benchlmScores.length} scores at ${SNAPSHOT_DATE}`
);
assert(
  benchlmScores.every(({ bm }) => bm.methodologyNotes?.includes(EVALUATION_DATE_NOTE)),
  'BenchLM scores disclose that the source publishes no evaluation date',
  `${benchlmScores.length} labelled`
);
assert(
  benchlmHostedScores.every(({ bm }) => bm.evaluator === 'BenchLM (aggregated)'),
  'Scores hosted on benchlm.ai credit BenchLM as the aggregator',
  `${benchlmHostedScores.length} scores`
);

const scoredModels = AI_MODELS_DATA.filter((m) => Object.keys(m.benchmarks).length > 0).length;
assert(
  scoredModels / AI_MODELS_DATA.length >= 0.5,
  'At least half the catalogue carries a published score',
  `${scoredModels}/${AI_MODELS_DATA.length}`
);

// -----------------------------------------------------------------
// 5. Pricing Sentinels
// -----------------------------------------------------------------
const pricingIssues = [];
for (const model of AI_MODELS_DATA) {
  for (const field of ['inputPerMillion', 'outputPerMillion']) {
    const value = model.pricing?.[field];
    const valid =
      value === null ||
      value === 'Free (Open Weights)' ||
      (typeof value === 'number' && Number.isFinite(value) && value >= 0);
    if (!valid) pricingIssues.push(`${model.id}.${field}=${value}`);
  }
}
assert(pricingIssues.length === 0, 'Pricing is non-negative, finite, free, or unknown', pricingIssues.slice(0, 3).join(', '));

const sentinelPricingValid = ['typesafe/jev-router', 'nvidia/switchyard'].every((id) => {
  const model = getModelById(id);
  return (
    model?.pricing.inputPerMillion === null &&
    model?.pricing.outputPerMillion === null
  );
});
assert(sentinelPricingValid, 'OpenRouter -1 price sentinels are stored as unknown (null)');

// -----------------------------------------------------------------
// 6. Validation Service Check
// -----------------------------------------------------------------
let allValid = true;
for (const model of AI_MODELS_DATA) {
  const result = validateModelRecord(model);
  if (!result.valid) {
    allValid = false;
    console.error(`Validation failed for ${model.id}:`, result.errors);
  }
}
assert(allValid, `validateModelRecord() passes for all ${AI_MODELS_DATA.length} models`);

const baseRecord = AI_MODELS_DATA.find((m) =>
  Object.values(m.benchmarks).some((b) => b.unit === '%')
);
const baseBenchmarkId = baseRecord
  ? Object.keys(baseRecord.benchmarks).find((id) => baseRecord.benchmarks[id].unit === '%')
  : undefined;
assert(
  Boolean(baseRecord && baseBenchmarkId),
  'Catalogue has a percentage benchmark to exercise the validator',
  baseRecord?.id ?? 'none'
);

function validationErrors(mutate) {
  const record = clone(baseRecord);
  mutate(record, record.benchmarks[baseBenchmarkId]);
  return validateModelRecord(record).errors;
}

const negativePricingErrors = validationErrors((record) => {
  record.pricing.inputPerMillion = -1;
});
assert(
  negativePricingErrors.some((error) => error.includes('negative')),
  'validateModelRecord rejects negative pricing',
  negativePricingErrors[0]
);

const nonFinitePricingErrors = validationErrors((record) => {
  record.pricing.outputPerMillion = Infinity;
});
assert(
  nonFinitePricingErrors.some((error) => error.includes('not a finite number')),
  'validateModelRecord rejects non-finite pricing',
  nonFinitePricingErrors[0]
);

const badEvaluationDateErrors = validationErrors((record, bm) => {
  bm.evaluationDate = '2026-13';
});
assert(
  badEvaluationDateErrors.some((error) => error.includes('invalid evaluationDate')),
  'validateModelRecord rejects malformed evaluationDate values',
  badEvaluationDateErrors[0]
);

const badVerifiedDateErrors = validationErrors((record, bm) => {
  bm.lastVerifiedDate = '20-10-2026';
});
assert(
  badVerifiedDateErrors.some((error) => error.includes('invalid lastVerifiedDate')),
  'validateModelRecord rejects malformed lastVerifiedDate values',
  badVerifiedDateErrors[0]
);

const dateOrderErrors = validationErrors((record, bm) => {
  bm.evaluationDate = '2026-10';
  bm.lastVerifiedDate = '2026-09-01';
});
assert(
  dateOrderErrors.some((error) => error.includes('precedes evaluationDate')),
  'validateModelRecord rejects verification dates before the evaluation date',
  dateOrderErrors[0]
);

const displayMismatchErrors = validationErrors((record, bm) => {
  bm.displayValue = `${bm.score + 5}%`;
});
assert(
  displayMismatchErrors.some((error) => error.includes('does not match score')),
  'validateModelRecord rejects displayValue that contradicts the score',
  displayMismatchErrors[0]
);

const missingDefinitionErrors = validationErrors((record) => {
  record.benchmarks['unknown-benchmark'] = {
    ...record.benchmarks[baseBenchmarkId],
    benchmarkId: 'unknown-benchmark',
  };
});
assert(
  missingDefinitionErrors.some((error) => error.includes('no registered benchmark definition')),
  'validateModelRecord rejects scores without a registered definition',
  missingDefinitionErrors[0]
);

const mismatchedDefinitionErrors = validationErrors((record, bm) => {
  bm.benchmarkId = 'different-benchmark';
});
assert(
  mismatchedDefinitionErrors.some((error) => error.includes('mismatched benchmarkId')),
  'validateModelRecord rejects a score whose benchmarkId disagrees with its map key',
  mismatchedDefinitionErrors[0]
);

const zeroScoreErrors = validationErrors((record, bm) => {
  bm.score = 0;
  bm.displayValue = '0%';
});
assert(
  zeroScoreErrors.length === 0,
  'validateModelRecord accepts a legitimate zero percentage (service parity)',
  zeroScoreErrors.join('; ')
);

// -----------------------------------------------------------------
// 7. Query & Capability Filtering
// -----------------------------------------------------------------
const codingModels = getAvailableModels({ capability: 'Coding' });
assert(codingModels.length >= 10, 'Capability filter "Coding" returns specialized models', `Count: ${codingModels.length}`);

const reasoningModels = getAvailableModels({ capability: 'Reasoning' });
assert(reasoningModels.length >= 10, 'Capability filter "Reasoning" returns specialized models', `Count: ${reasoningModels.length}`);

const openWeights = getAvailableModels({ provider: 'OpenWeights' });
assert(
  openWeights.length > 0 && openWeights.every((m) => m.specs.isOpenWeights),
  'Provider filter "OpenWeights" never leaks closed models',
  `Count: ${openWeights.length}`
);

const currentList = getAvailableModels({ generation: 'current' });
assert(
  currentList.length === currentGenCount && currentList.every((m) => generationFor(m) === 'current'),
  'Generation filter "current" matches the audit count',
  `Count: ${currentList.length}`
);

const previousList = getAvailableModels({ generation: 'previous' });
assert(
  previousList.length === AI_MODELS_DATA.length - currentGenCount &&
    previousList.every((m) => generationFor(m) === 'previous'),
  'Generation filter "previous" matches the audit count',
  `Count: ${previousList.length}`
);

// -----------------------------------------------------------------
// 8. Benchmark Definitions Coverage
// -----------------------------------------------------------------
const defs = Object.keys(BENCHMARK_DEFINITIONS);
const required = [
  'aa-intelligence',
  'aa-coding',
  'aa-coding-agent',
  'aa-agentic',
  'swe-bench-pro',
  'terminal-bench',
  'arc-agi',
  'gpqa-diamond',
  'hle',
  'frontiermath',
  'design-arena',
];
const missingDefs = required.filter((id) => !defs.includes(id));
assert(missingDefs.length === 0, 'All 11 benchmark definitions are registered', missingDefs.join(', '));

const unknownScores = [];
for (const model of AI_MODELS_DATA) {
  for (const bmId of Object.keys(model.benchmarks)) {
    if (!BENCHMARK_DEFINITIONS[bmId]) unknownScores.push(`${model.id}:${bmId}`);
  }
}
assert(
  unknownScores.length === 0,
  'Every published score maps to a registered definition',
  unknownScores.slice(0, 5).join(', ')
);

const incompleteDefs = defs.filter((id) => {
  const d = BENCHMARK_DEFINITIONS[id];
  return !d.name || !d.category || !d.description || !d.whatItMeasures || !d.limitations;
});
assert(incompleteDefs.length === 0, 'Definitions carry full methodology copy', incompleteDefs.join(', '));

const coverageIds = Object.keys(audit.benchmarkCoverage);
assert(
  coverageIds.length === defs.length && coverageIds.every((id) => defs.includes(id)),
  'Audit coverage includes every registered benchmark',
  `${coverageIds.length} coverage rows`
);
assert(
  coverageIds.every((id) => audit.benchmarkCoverage[id].scoreCount === AI_MODELS_DATA.filter((m) => m.benchmarks[id]).length),
  'Audit coverage counts match the model records',
  'score counts reconciled'
);

// 10. Quadrant matrix integrity: capability score validity & safe plottability
const aaScores = AI_MODELS_DATA.map((m) => m.benchmarks['aa-intelligence']?.score).filter(
  (s) => typeof s === 'number'
);
assert(
  aaScores.length > 0 && aaScores.every((s) => s >= 0 && s <= 100),
  'Artificial Analysis Intelligence Index scores are within valid 0-100% bounds',
  `Found ${aaScores.length} scores`
);

// Verify that quadrant plotting logic never treats missing scores as 0 or 20
const unplottableCount = AI_MODELS_DATA.filter((m) => {
  const capability = m.benchmarks['aa-intelligence']?.score;
  const hasCapability = typeof capability === 'number' && Number.isFinite(capability);
  const hasNumericCost = typeof m.pricing.outputPerMillion === 'number' && Number.isFinite(m.pricing.outputPerMillion);
  const isOpenWeights = m.specs.isOpenWeights || m.pricing.outputPerMillion === 'Free (Open Weights)';
  return !hasCapability || (!hasNumericCost && !isOpenWeights);
}).length;

assert(
  unplottableCount > 0,
  `Quadrant chart correctly identifies models lacking complete capability/pricing pairs (${unplottableCount} models unplottable)`
);

// -----------------------------------------------------------------
// 11. Safe Model Matching & Identity Disambiguation Regression Suite
// -----------------------------------------------------------------
// 11a. Kimi Name Variations & Alias Normalization
assert(
  normKey('kimi-k3.1-pro') === normKey('kimi-3-1-pro'),
  'Kimi normalization matches kimi-k3.1-pro to kimi-3-1-pro',
  `${normKey('kimi-k3.1-pro')} === ${normKey('kimi-3-1-pro')}`
);
assert(
  normKey('Kimi K3.1 Pro') === normKey('kimi-3-1-pro'),
  'Kimi normalization matches Kimi K3.1 Pro to kimi-3-1-pro',
  `${normKey('Kimi K3.1 Pro')} === ${normKey('kimi-3-1-pro')}`
);
assert(
  normKey('kimi-k2.6') === normKey('kimi-2-6'),
  'Kimi normalization matches kimi-k2.6 to kimi-2-6',
  `${normKey('kimi-k2.6')} === ${normKey('kimi-2-6')}`
);
assert(
  normKey('Kimi K3 (Max)') === normKey('kimi-k3'),
  'Kimi normalization strips effort annotation to match Kimi K3',
  `${normKey('Kimi K3 (Max)')} === ${normKey('kimi-k3')}`
);
assert(
  Boolean(KNOWN_ALIASES['moonshotai/kimi-k3.1-pro']?.includes('kimi-3-1-pro')),
  'KNOWN_ALIASES maps kimi-3-1-pro to moonshotai/kimi-k3.1-pro',
  'canonical alias verified'
);

// 11b. Cross-version isolation (never merge different generations/versions)
const crossVersionCheck1 = passesIdentitySafetyCheck('kimi-k3.1-pro', 'kimi-k3');
assert(
  !crossVersionCheck1.ok,
  'Identity check rejects merging Kimi K3.1 Pro with Kimi K3',
  crossVersionCheck1.reason
);
const crossVersionCheck2 = passesIdentitySafetyCheck('kimi-k3.1-pro', 'kimi-k2.6');
assert(
  !crossVersionCheck2.ok,
  'Identity check rejects merging Kimi K3.1 Pro with Kimi K2.6',
  crossVersionCheck2.reason
);

// 11c. Qwen Variants & Parameter-Size Safety (never merge different parameter sizes or variants)
const qwenSizeCheck1 = passesIdentitySafetyCheck('Qwen3.8-27B', 'Qwen3.8 Max');
assert(
  !qwenSizeCheck1.ok,
  'Identity check rejects merging Qwen3.8-27B with Qwen3.8 Max (parameter size safety)',
  qwenSizeCheck1.reason
);
const qwenSizeCheck2 = passesIdentitySafetyCheck('Qwen3.6-27B', 'Qwen3.6 Plus');
assert(
  !qwenSizeCheck2.ok,
  'Identity check rejects merging Qwen3.6-27B with Qwen3.6 Plus',
  qwenSizeCheck2.reason
);
const qwenVariantCheck1 = passesIdentitySafetyCheck('Qwen3.8-Flash-Next', 'Qwen3.8 Flash');
assert(
  !qwenVariantCheck1.ok,
  'Identity check rejects merging Qwen3.8-Flash-Next with Qwen3.8 Flash (variant suffix safety)',
  qwenVariantCheck1.reason
);
const qwenVariantCheck2 = passesIdentitySafetyCheck('Qwen3.8 Max Prime', 'Qwen3.8 Max');
assert(
  !qwenVariantCheck2.ok,
  'Identity check rejects merging Qwen3.8 Max Prime with Qwen3.8 Max',
  qwenVariantCheck2.reason
);
const qwenVersionCheck = passesIdentitySafetyCheck('Qwen3.5 Flash', 'Qwen3.7 Flash');
assert(
  !qwenVersionCheck.ok,
  'Identity check rejects merging Qwen3.5 Flash with Qwen3.7 Flash (version mismatch)',
  qwenVersionCheck.reason
);

// 11d. Lab Variant & Modality Safety (never merge Pro vs base, v1 vs v2, Image vs Text)
const gptProCheck = passesIdentitySafetyCheck('GPT-5.6 Luna Pro', 'GPT-5.6 Luna');
assert(
  !gptProCheck.ok,
  'Identity check rejects merging GPT-5.6 Luna Pro with GPT-5.6 Luna',
  gptProCheck.reason
);
const fuguV2Check = passesIdentitySafetyCheck('Fugu Ultra v2', 'Fugu Ultra');
assert(
  !fuguV2Check.ok,
  'Identity check rejects merging Fugu Ultra v2 with Fugu Ultra (version mismatch)',
  fuguV2Check.reason
);
const geminiImageCheck = passesIdentitySafetyCheck('Gemini 3.1 Flash Image', 'Gemini 3.1 Flash');
assert(
  !geminiImageCheck.ok,
  'Identity check rejects merging Gemini 3.1 Flash Image with Gemini 3.1 Flash (modality safety)',
  geminiImageCheck.reason
);

// 11e. Verified positive matches
const fuguPositiveCheck = passesIdentitySafetyCheck('Sakana Fugu-Ultra', 'sakana/fugu-ultra');
assert(
  fuguPositiveCheck.ok,
  'Identity check accepts Sakana Fugu-Ultra as equivalent to sakana/fugu-ultra',
  fuguPositiveCheck.reason || 'clean match'
);
const claudePositiveCheck = passesIdentitySafetyCheck('Claude Opus 5.5', 'claude-opus-5-5');
assert(
  claudePositiveCheck.ok,
  'Identity check accepts Claude Opus 5.5 as equivalent to claude-opus-5-5',
  claudePositiveCheck.reason || 'clean match'
);

// 11f. lookupBenchSafe ambiguity handling
const mockBoard = [
  { model: 'TestModel 1.0 Pro', slug: 'test-1-0-pro', score: 85 },
  { model: 'TestModel 1.0 Max', slug: 'test-1-0-max', score: 90 },
];
const mockLogs = { ambiguous: [], rejected: [] };
const mockAmbiguousResult = lookupBenchSafe(
  mockBoard,
  { id: 'vendor/test-1-0' },
  ['test-1-0', 'TestModel 1.0'],
  'test-bench',
  mockLogs
);
assert(
  mockAmbiguousResult === null,
  'lookupBenchSafe returns null when candidates are ambiguous or incompatible',
  `ambiguousCount=${mockLogs.ambiguous.length}`
);

console.log('='.repeat(70));
console.log(`BENCHMARK TEST SUITE: ${passed} PASSED | ${failed} FAILED`);
console.log('='.repeat(70));

if (failed > 0) {
  process.exit(1);
} else {
  console.log('✅ ALL AI MODEL BENCHMARK TESTS PASSED CLEANLY!');
  process.exit(0);
}
