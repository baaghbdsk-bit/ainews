import assert from 'node:assert/strict';
import { publisherName } from '../src/lib/publisher.ts';
const internal = 'Google News — AI tag-filtered (launch/release/unveils/announces)';
assert.equal(publisherName(internal,'https://news.google.com/rss/articles/test'), 'Google News');
assert.equal(publisherName(internal,'https://news.google.com/rss/articles/test','Example Journal'), 'Example Journal');
assert.equal(publisherName('Google News — OpenAI','https://www.example.org/report'), 'example.org');
assert.equal(publisherName('MIT Technology Review','https://example.org'), 'MIT Technology Review');
import { trend, earlierStory, interests, toggle } from '../src/lib/reader.ts';
import { deduplicateStories } from '../src/lib/story-dedup.ts';
import { calendar, reminder } from '../src/lib/events.ts';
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

const base = story({slug:'a',company:'Lab',title:'Lab launches a powerful new image editor',topic:'Products'});
const group = deduplicateStories([base,
  {...base,slug:'b',sourceUrl:'https://www.example.com/other'},
  {...base,slug:'c',sourceUrl:'https://other.example/report',upvoteCount:2},
  {...base,slug:'d',sourceUrl:'javascript:invalid',source:''},
]);
assert.equal(group.length,1);
assert.equal(group[0].coverageCount,2);
assert.equal(group[0].reports.length,3);
assert.equal(group[0].upvoteCount,2);
const today = trend(base,base.date);
assert.equal(today.age,0);
assert.equal(trend(base,'2026-10-30').score,today.score/2);
assert.ok(trend(group[0],base.date).score>today.score);
assert.ok(trend({...base,upvoteCount:10000},base.date).score<=today.score+20);
assert.deepEqual(toggle(toggle([],base.slug),base.slug),[]);
const named = {...base,relatedModels:[{id:'lab/model',name:'New Model'}]};
assert.deepEqual(interests(named,['Lab'],['Products'],['editor'],['lab/model']),[['Lab'],['Products'],['editor'],['New Model']]);
assert.ok(earlierStory(named,{...named,slug:'old',date:'2026-10-23'}));
assert.ok(!earlierStory(named,{...named,slug:'future',date:'2026-10-27'}));
assert.equal(new Set(calendar.map(e=>e.id)).size,calendar.length);
for(const event of calendar){
  const ics=reminder(event);
  assert.match(ics,/TRIGGER:-P1D/);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.includes(event.source));
}
assert.match(reminder(calendar.find(e=>e.id==='aaai-27')),/DTEND;VALUE=DATE:20270224/);
assert.match(reminder(calendar.find(e=>e.id==='icml-27-paper')),/DTSTART:20270123T115900Z/);
console.log('Daily digest, reader and calendar regression tests passed.');
