import assert from 'node:assert/strict';
import { selectDigestHighlights } from '../src/lib/digest-priority.ts';
import { extractCompany } from '../src/lib/story-company.ts';

function story(overrides) {
  return {
    id: overrides.slug,
    slug: overrides.slug,
    title: overrides.title,
    summary: overrides.summary ?? '',
    significance: '',
    source: overrides.source ?? overrides.company,
    sourceUrl: 'https://example.com/story',
    company: overrides.company,
    imageUrl: null,
    deck: null,
    keyPoints: null,
    whyItMatters: null,
    topic: overrides.topic ?? 'Products',
    date: '2026-10-26',
    day: '26',
    month: 'Oct',
    year: '2026',
    color: 'cyan',
  };
}

const stories = [
  story({
    slug: 'routine-openai-update',
    title: 'OpenAI shares a customer story about AI workflows',
    company: 'OpenAI',
  }),
  story({
    slug: 'google-research',
    title: 'Google publishes new AI research findings',
    company: 'Google',
    topic: 'Research',
  }),
  story({
    slug: 'terra',
    title: 'Introducing GPT-6.1 Terra',
    summary: 'OpenAI introduces a new frontier model for fast computer use.',
    company: 'OpenAI',
    topic: 'Models',
  }),
  story({
    slug: 'amazon-platform',
    title: 'Amazon expands its cloud AI platform',
    company: 'Amazon',
    topic: 'Dev Tools & Infra',
  }),
  story({
    slug: 'anthropic-business',
    title: 'Anthropic announces an enterprise partnership',
    company: 'Anthropic',
    topic: 'Business',
  }),
  story({
    slug: 'meta-research',
    title: 'Meta publishes a new evaluation report',
    company: 'Meta',
    topic: 'Research',
  }),
];

const highlights = selectDigestHighlights(stories);
const titles = highlights.map((highlight) => highlight.title);

assert.equal(titles[0], 'Introducing GPT-6.1 Terra');
assert.ok(titles.includes('Introducing GPT-6.1 Terra'), 'major model launch should be highlighted');
assert.equal(new Set(highlights.map((highlight) => highlight.company)).size, 5);

// New codename launch without "OpenAI" in the title (e.g. "GPT launches Skydive")
assert.equal(extractCompany({ title: 'GPT launches Skydive' }), 'OpenAI');

const skydiveStories = [
  story({
    slug: 'routine-google',
    title: 'Google shares a customer story about cloud workflows',
    company: 'Google',
  }),
  story({
    slug: 'routine-meta',
    title: 'Meta publishes a developer tutorial on caching',
    company: 'Meta',
  }),
  story({
    slug: 'skydive-1',
    title: 'GPT launches Skydive for autonomous workflows',
    company: '',
    source: 'TechCrunch',
    topic: 'Products',
  }),
  story({
    slug: 'skydive-2',
    title: 'GPT launches Skydive',
    company: '',
    source: 'The Verge',
    topic: 'Products',
  }),
  story({
    slug: 'skydive-3',
    title: 'GPT launches Skydive in global rollout',
    company: '',
    source: 'VentureBeat',
    topic: 'Products',
  }),
  story({
    slug: 'skydive-4',
    title: 'GPT launches Skydive across ChatGPT',
    company: '',
    source: 'Hacker News AI',
    topic: 'Products',
  }),
];

const skydiveHighlights = selectDigestHighlights(skydiveStories, 5);
assert.ok(
  skydiveHighlights[0].title.includes('Skydive'),
  `Expected Skydive to rank #1 via Tier-1 family + launch + multi-outlet buzz, got: ${skydiveHighlights[0].title}`,
);

console.log('Daily digest priority regression tests passed.');
