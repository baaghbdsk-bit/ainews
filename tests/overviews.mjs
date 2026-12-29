import assert from 'node:assert/strict';
import { resolveCardSummary, readyForFeed, readyForHighlights, validateOverview } from '../src/lib/overview.ts';
import { extractiveSummary, summarizeArticle } from '../src/lib/feeds/summarize.ts';

const title = 'Example Labs releases a code review assistant';
const story = { title, sourceUrl: 'https://example.org/release' };
const facts = [
  'The assistant can review changes across 12 files in one request and flag inconsistent function names before developers merge their work.',
  'Developers can run the checks locally from the command line without sending their source code to a remote service.',
  'The first release supports Python and Rust projects, and the company has published a migration guide for existing users.',
];
const full = facts.join(' ');
const points = facts.map((text, source) => ({ text, source }));
for (const summary of [title, title + ' - Business News Daily', 'Warning: This is a cached snapshot of the original page.',
  'The page you were on is trying to send you to an invalid web address.', 'Subscribe to our newsletter for the latest developments in artificial intelligence.']) {
  assert.equal(resolveCardSummary({ title, summary }), '');
}
assert.equal(extractiveSummary({ title: 'Example Labs denies funding rumors' }).deck, '');
assert.equal(extractiveSummary({ title: 'Researchers explore quantum algorithms' }).deck, '');
assert.equal(resolveCardSummary({ title, deck: title, summary: full }), full);
assert.equal(resolveCardSummary({ title, deck: title + '. ' + full + ' ' + facts[0] }), full);
assert.equal(readyForFeed({ ...story, summary: facts[0] }), true);
assert.equal(readyForHighlights({ ...story, summary: facts[0] }), false);
assert.equal(readyForHighlights({ ...story, deck: full }), true);
assert.equal(readyForHighlights({ title, deck: full }), false);
assert.equal(readyForFeed(story), false);
assert.equal(resolveCardSummary({ title, deck: 'Try again later, or contact the app or website owner. Read the CloudFront documentation to troubleshoot this error for your customers.' }), '');
assert.equal(resolveCardSummary({ title, summary: 'The company expects developers to use its tools for a variety of' }), '');
assert.equal(resolveCardSummary({ title, deck: 'Market analysts and industry observers are closely monitoring the strategic developments.' }), '');
assert.equal(readyForFeed({ ...story, title: 'Breaking: ' + title }), true);
assert.equal(readyForHighlights({ ...story, title: 'Breaking: ' + title }), false);
assert.equal(validateOverview(title, facts, { points }), full);
for (const text of [facts[0].replace('12', '120'), facts[0].replace('can', 'cannot'), title + '.', 'Subscribe to our daily updates.']) {
  assert.equal(validateOverview(title, facts, { points: [{ source: 0, text }, ...points.slice(1)] }), '');
}
assert.equal(validateOverview(title, facts, { points: [points[0], points[1], { source: 40, text: facts[2] }] }), '');
assert.equal(validateOverview(title, facts, { points: [points[1]] }), '');
const input = { title, body: full };
const local = extractiveSummary(input);
assert.ok(readyForHighlights({ ...story, deck: local.deck }));
assert.equal(local.brief, null);

process.env.LLM_API_KEY = 'fixture';
process.env.LLM_BASE_URL = 'https://example.invalid';
process.env.LLM_MODEL = 'fixture-model';
for (const name of Object.keys(process.env)) if (name.startsWith('LLM_FALLBACK')) delete process.env[name];
let calls = 0;
let reply = { points };
globalThis.fetch = async (_url, init) => {
  calls++;
  const payload = JSON.parse(init.body);
  assert.deepEqual(JSON.parse(payload.messages.at(-1).content).evidence, facts);
  if (!reply) return new Response('', { status: 429 });
  return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
};
assert.equal((await summarizeArticle({ title, summary: title })).deck, '');
assert.equal(calls, 0);
assert.equal((await summarizeArticle(input)).model, 'fixture-model');
reply = { points: [points[0]] };
assert.equal((await summarizeArticle(input)).deck, local.deck);
reply = null;
const throttled = await summarizeArticle(input);
assert.equal(throttled.rateLimited, true);
assert.equal(throttled.deck, local.deck);
console.log('Overview validation, extraction, provider fallback and feed eligibility passed.');
