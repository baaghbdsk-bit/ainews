import { createClient } from '@supabase/supabase-js';
import { writeFile } from 'node:fs/promises';
import { supabaseUrl, supabaseServiceRoleKey } from '../src/lib/env.ts';
import { editorialReview, resolveCardSummary } from '../src/lib/overview.ts';

import { extractArticle } from '../src/lib/feeds/extract-article.ts';
import { reviewArticle } from '../src/lib/feeds/editorial.ts';

const db = createClient(supabaseUrl(), supabaseServiceRoleKey(), { auth: { persistSession: false } });
const offset = Number(process.argv.find(a => a.startsWith('--offset='))?.split('=')[1] ?? 0);
if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid offset');
const { data, error } = await db.from('stories')
  .select('id,updated_at,slug,title,source_url,summary,deck,significance,event_date')
  .eq('status', 'published').order('event_date', { ascending: false }).order('id').range(offset, offset + 99);
if (error) throw error;
const apply = process.argv.includes('--apply');
const preview = process.argv.find(a => a.startsWith('--preview='))?.slice(10);
if (preview && apply) throw new Error('Preview requires a dry run');
const articles = [];
const limit = Math.min(25, Math.max(0, Number(process.argv.find(a => a.startsWith('--check='))?.split('=')[1] ?? 0)));
const counts = { reviewed: data.length, feed: 0, highlights: 0, checked: 0, recoverable: 0, recoveredHighlights: 0, updated: 0 };
const { error: queueError } = await db.from('news_review_candidates').select('dedupe_key').limit(1);
if (queueError) console.warn('Review queue unavailable:', queueError.code);
const reasons = {};
const prioritized = data.sort((a,b) => Number(Boolean(resolveCardSummary(b))) - Number(Boolean(resolveCardSummary(a))));
for (const row of prioritized) {
  const story = { ...row, sourceUrl: row.source_url };
  const review = editorialReview(story);
  if (review.feed) counts.feed++;
  if (review.highlights) counts.highlights++;
  for (const reason of review.reasons) reasons[reason] = (reasons[reason] || 0) + 1;
  if (process.argv.includes('--detail')) console.log(row.slug, review.score, review.reasons);
  if (review.highlights || counts.checked >= limit || !row.source_url) continue;
  counts.checked++;
  const result = await extractArticle(row.source_url, row.title);
  if (result.status !== 'ok') continue;
  const { deck, accepted, source } = reviewArticle(row.title, result.finalUrl, result.article.body);
  if (!accepted || deck.length < resolveCardSummary(story).length && review.feed) continue;
  if (editorialReview({title: row.title, sourceUrl: result.finalUrl, deck}).highlights) counts.recoveredHighlights++;
  counts.recoverable++;
  articles.push({date:row.event_date, title:row.title, source, url:result.finalUrl, deck});
  if (!apply) continue;
  const {data: saved, error: failure} = await db.from('stories').update({
    source, source_url: result.finalUrl,
    body: result.article.body, deck, summary_attempts: 0, llm_model: null,
    why_it_matters: null, key_points: null, llm_generated_at: null,
  }).eq('id', row.id).eq('updated_at', row.updated_at).eq('status', 'published').select('id');
  if (failure) throw failure;
  counts.updated += saved.length;
}
console.log({apply, ...counts, reasons});
if (preview) {
  const escape = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const cards = articles.map(a => `<article><small>${escape(a.date)} · ${escape(a.source)}</small><h2>${escape(a.title)}</h2><p>${escape(a.deck)}</p><a href="${escape(a.url)}" rel="noreferrer">Read original ↗</a></article>`);
  await writeFile(preview, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>NeuBench editorial preview</title><style>body{margin:auto;padding:24px;max-width:680px;font:17px/1.6 system-ui;color:#ecedf0;background:#14171a}h1,h2{line-height:1.22;letter-spacing:-.02em}h2{font-size:1.35em;margin:8px 0}article{padding:28px 0;border-top:1px solid #343942}a{color:#ff974d}small{color:#b7bdc5}</style>
  <main><h1>NeuBench editorial preview</h1><p>${articles.length} proposed repairs from ${counts.checked} article checks. These summaries use excerpts from the linked pages. No changes have been published.</p>${cards.join('')}</main></html>`, {flag:'wx'});
}
